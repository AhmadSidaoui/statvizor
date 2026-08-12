// Disposable, self-cleaning smoke test for formula-type sources. Creates its
// own throwaway workspace/user/entities/signals (never touches real data),
// seeds quantity/unit_price values, creates a formula source computing
// quantity * unit_price, runs it, and asserts sales_amount lands correctly —
// then deletes everything it made. Run with: npx tsx prisma/test-formula-source.ts
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import * as jwt from 'jsonwebtoken';

const prisma = new PrismaClient();
const API_BASE = 'http://localhost:3000';

async function main() {
  const stamp = Date.now();
  const email = `formula-test-${stamp}@example.com`;

  const user = await prisma.user.create({
    data: { email, passwordHash: 'x', isAdmin: false, emailVerified: true, status: 'approved' },
  });
  const workspace = await prisma.workspace.create({ data: { name: `formula-test-${stamp}` } });
  await prisma.workspaceMember.create({ data: { userId: user.id, workspaceId: workspace.id, role: 'owner' } });

  // Exercises the real HTTP API (create + run the formula source) rather than
  // calling SourcesService directly, so this test proves the whole stack —
  // DTO validation, controller, service — the same way a real client would.
  // Mint a short-lived token with the app's own JWT_SECRET instead of going
  // through /auth/login (this user has no password to log in with).
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET not set — is backend/.env loaded?');
  const token = jwt.sign({ sub: user.id, email: user.email, isAdmin: false }, secret, { expiresIn: '10m' });

  async function api(path: string, opts: { method?: string; body?: unknown } = {}) {
    const res = await fetch(`${API_BASE}${path}`, {
      method: opts.method ?? 'GET',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const text = await res.text();
    const json = text ? JSON.parse(text) : null;
    if (!res.ok) throw new Error(`${opts.method ?? 'GET'} ${path} -> ${res.status}: ${JSON.stringify(json)}`);
    return json;
  }

  try {
    // Seed two entities (Widget A has both inputs; Widget B is missing
    // unit_price to prove the "only compute where all inputs exist" rule).
    const quantitySignal = await prisma.signal.create({
      data: { workspaceId: workspace.id, name: 'quantity', aggregationLevel: 'daily' },
    });
    const unitPriceSignal = await prisma.signal.create({
      data: { workspaceId: workspace.id, name: 'unit_price', aggregationLevel: 'daily' },
    });
    const salesSignal = await prisma.signal.create({
      data: { workspaceId: workspace.id, name: 'sales_amount', aggregationLevel: 'daily' },
    });

    const widgetA = await prisma.entity.create({ data: { workspaceId: workspace.id, type: 'Product', name: 'Widget A' } });
    const widgetB = await prisma.entity.create({ data: { workspaceId: workspace.id, type: 'Product', name: 'Widget B' } });

    // A placeholder DataSource row to satisfy DailyValue.sourceId (not the
    // formula source itself — these are the "existing sales_amount" and raw
    // input values as if a real SQL/file source had imported them earlier).
    const seedSource = await prisma.dataSource.create({
      data: {
        workspaceId: workspace.id,
        type: 'sql',
        name: 'seed',
        entityColumn: 'x',
        entityType: 'Product',
        timestampColumn: 'x',
        aggregationLevel: 'daily',
        signalColumns: [],
      },
    });

    const date = new Date('2026-08-01T00:00:00.000Z');
    await prisma.dailyValue.createMany({
      data: [
        { entityId: widgetA.id, signalId: quantitySignal.id, date, value: 10, sourceId: seedSource.id },
        { entityId: widgetA.id, signalId: unitPriceSignal.id, date, value: 2.5, sourceId: seedSource.id },
        // Pre-existing sales_amount for Widget A — deliberately wrong (100)
        // to prove the formula source really overwrites it (10 * 2.5 = 25).
        { entityId: widgetA.id, signalId: salesSignal.id, date, value: 100, sourceId: seedSource.id },
        // Widget B: quantity only, no unit_price — must NOT get a computed
        // sales_amount at all.
        { entityId: widgetB.id, signalId: quantitySignal.id, date, value: 4, sourceId: seedSource.id },
      ],
    });

    console.log('Seeded: Widget A (quantity=10, unit_price=2.5, sales_amount=100 [stale]); Widget B (quantity=4 only)');

    const source = await api(`/workspaces/${workspace.id}/sources`, {
      method: 'POST',
      body: {
        name: 'Compute sales_amount',
        type: 'formula',
        formula: "signal('quantity') * signal('unit_price')",
        entityType: 'Product',
        aggregationLevel: 'daily',
        signalColumns: [{ column: 'result', signal: 'sales_amount' }],
      },
    });
    console.log('Created formula source:', source.id, '| formula:', source.formula);

    await api(`/workspaces/${workspace.id}/sources/${source.id}/run`, { method: 'POST' });

    // The run is async (fire-and-forget on the server side) — poll until it
    // leaves "running", same as the frontend's polling does.
    let finished: any;
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 300));
      finished = await api(`/workspaces/${workspace.id}/sources/${source.id}`);
      if (finished.lastRunStatus !== 'running') break;
    }
    console.log('Run finished:', finished.lastRunStatus, '-', finished.lastRunMessage);
    if (finished.lastRunStatus !== 'success') {
      throw new Error(`Expected run to succeed, got "${finished.lastRunStatus}": ${finished.lastRunMessage}`);
    }

    const resultA = await prisma.dailyValue.findUnique({
      where: { entityId_signalId_date: { entityId: widgetA.id, signalId: salesSignal.id, date } },
    });
    const resultB = await prisma.dailyValue.findUnique({
      where: { entityId_signalId_date: { entityId: widgetB.id, signalId: salesSignal.id, date } },
    });

    console.log('Widget A sales_amount after run:', resultA?.value);
    console.log('Widget B sales_amount after run:', resultB?.value ?? '(none — expected, missing unit_price)');

    const failures: string[] = [];
    if (resultA?.value !== 25) failures.push(`Widget A: expected 25, got ${resultA?.value}`);
    if (resultB !== null) failures.push(`Widget B: expected no row, got ${resultB?.value}`);

    if (failures.length > 0) {
      console.error('FAILED:\n' + failures.join('\n'));
      process.exitCode = 1;
    } else {
      console.log('PASSED — quantity * unit_price correctly overwrote sales_amount for Widget A, and Widget B (missing an input) was correctly left untouched.');
    }
  } finally {
    // Clean up everything this script created — nothing about this test
    // should leave a trace in the real database.
    await prisma.workspace.delete({ where: { id: workspace.id } }).catch(() => undefined);
    await prisma.user.delete({ where: { id: user.id } }).catch(() => undefined);
    console.log('Cleaned up test workspace and user.');
  }
}

main()
  .catch((err) => {
    console.error('ERROR:', err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
