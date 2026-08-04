// Creates (or refreshes) a permanent "Demo Café" workspace, owned by a
// dedicated demo user, populated with fabricated-but-realistic data so it can
// be shown to recruiters/customers without touching any real customer data.
// Safe to re-run: entities/signals/hierarchy/user are found-or-created, and
// daily values use skipDuplicates so re-running never overwrites or
// duplicates anything — it only fills in whatever's missing.
import 'dotenv/config';
import { PrismaClient, Prisma } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { encryptSecret } from '../src/common/crypto.util';

const prisma = new PrismaClient();

const SALT_ROUNDS = 12;
const DEMO_EMAIL = 'demo@cafemanager.demo';
const DEMO_PASSWORD = 'DemoCafe2026!';
const WORKSPACE_NAME = 'Demo Café';
const HIERARCHY_NAME = 'Product Hierarchy';
const DAYS_OF_HISTORY = 120;

type ProductSeed = {
  name: string;
  category: string;
  basePrice: number;
  baseVolume: number;
  hasWeight: boolean;
};

const PRODUCTS: ProductSeed[] = [
  { name: 'Espresso', category: 'Coffee', basePrice: 3.0, baseVolume: 35, hasWeight: true },
  { name: 'Americano', category: 'Coffee', basePrice: 3.5, baseVolume: 28, hasWeight: true },
  { name: 'Cappuccino', category: 'Coffee', basePrice: 4.25, baseVolume: 30, hasWeight: true },
  { name: 'Latte', category: 'Coffee', basePrice: 4.5, baseVolume: 38, hasWeight: true },
  { name: 'Mocha', category: 'Coffee', basePrice: 4.75, baseVolume: 20, hasWeight: true },
  { name: 'Flat White', category: 'Coffee', basePrice: 4.5, baseVolume: 18, hasWeight: true },
  { name: 'Croissant', category: 'Pastries', basePrice: 3.25, baseVolume: 22, hasWeight: false },
  { name: 'Blueberry Muffin', category: 'Pastries', basePrice: 3.5, baseVolume: 18, hasWeight: false },
  { name: 'Cinnamon Roll', category: 'Pastries', basePrice: 3.75, baseVolume: 15, hasWeight: false },
  { name: 'Plain Bagel', category: 'Pastries', basePrice: 2.75, baseVolume: 20, hasWeight: false },
  { name: 'Iced Latte', category: 'Cold Drinks', basePrice: 5.0, baseVolume: 25, hasWeight: false },
  { name: 'Cold Brew', category: 'Cold Drinks', basePrice: 4.75, baseVolume: 22, hasWeight: false },
  { name: 'Iced Tea', category: 'Cold Drinks', basePrice: 3.5, baseVolume: 16, hasWeight: false },
  { name: 'Lemonade', category: 'Cold Drinks', basePrice: 3.75, baseVolume: 14, hasWeight: false },
  { name: 'Turkey Club', category: 'Sandwiches', basePrice: 8.5, baseVolume: 12, hasWeight: false },
  { name: 'Veggie Wrap', category: 'Sandwiches', basePrice: 7.75, baseVolume: 9, hasWeight: false },
  { name: 'Grilled Cheese', category: 'Sandwiches', basePrice: 6.5, baseVolume: 11, hasWeight: false },
];

const CATEGORIES = [...new Set(PRODUCTS.map((p) => p.category))];

// Products deliberately seeded below their own reorder threshold, so the
// Inventory dashboard's "low stock" flag has something to show.
const LOW_STOCK_PRODUCTS = new Set(['Cinnamon Roll', 'Grilled Cheese']);

function randomInt(min: number, max: number): number {
  return Math.floor(min + Math.random() * (max - min + 1));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

async function upsertDemoUser() {
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, SALT_ROUNDS);
  return prisma.user.upsert({
    where: { email: DEMO_EMAIL },
    create: { email: DEMO_EMAIL, passwordHash, isAdmin: false, emailVerified: true, status: 'approved' },
    update: { passwordHash, emailVerified: true, status: 'approved' },
  });
}

async function upsertDemoWorkspace(ownerId: string) {
  let workspace = await prisma.workspace.findFirst({
    where: { name: WORKSPACE_NAME, members: { some: { userId: ownerId, role: 'owner' } } },
  });
  if (!workspace) {
    workspace = await prisma.workspace.create({ data: { name: WORKSPACE_NAME } });
    await prisma.workspaceMember.create({ data: { userId: ownerId, workspaceId: workspace.id, role: 'owner' } });
  }
  return workspace;
}

async function upsertEntity(workspaceId: string, type: string, name: string) {
  const existing = await prisma.entity.findUnique({ where: { workspaceId_type_name: { workspaceId, type, name } } });
  if (existing) return existing;
  return prisma.entity.create({ data: { workspaceId, type, name } });
}

async function upsertSignal(
  workspaceId: string,
  name: string,
  unit: string | null,
  aggregationLevel: 'daily' | 'static',
) {
  const existing = await prisma.signal.findUnique({ where: { workspaceId_name: { workspaceId, name } } });
  if (existing) return existing;
  return prisma.signal.create({ data: { workspaceId, name, unit, aggregationLevel } });
}

// Mirrors DataService.getOrCreateManualSource — bulk-seeded values look
// exactly like values a real customer typed into the Manual Entry grid.
async function getOrCreateManualSource(workspaceId: string) {
  const existing = await prisma.dataSource.findFirst({ where: { workspaceId, type: 'manual' } });
  if (existing) return existing;
  return prisma.dataSource.create({
    data: {
      workspaceId,
      type: 'manual',
      name: 'Manual Entry',
      entityColumn: '',
      entityType: '',
      aggregationLevel: 'daily',
      signalColumns: [],
    },
  });
}

async function seedFakeSqlSource(workspaceId: string, signals: Record<string, { id: string }>) {
  const existing = await prisma.dataSource.findFirst({ where: { workspaceId, name: 'POS Daily Sales Export' } });
  if (existing) return existing;

  const connection = await prisma.databaseConnection.create({
    data: {
      workspaceId,
      name: 'POS SQL Server (Demo)',
      host: 'pos-db.cafemanager-demo.internal',
      port: 1433,
      database: 'cafe_pos',
      username: 'cafe_reader',
      encryptedPassword: encryptSecret('demo-password-not-real'),
      encryptOption: true,
      trustServerCertificate: false,
      executionMode: 'direct',
    },
  });

  const signalColumns: Prisma.InputJsonValue = [
    { column: 'revenue', signal: 'sales_amount', unit: 'USD' },
    { column: 'units', signal: 'units_sold' },
    { column: 'cost', signal: 'cost_of_goods', unit: 'USD' },
  ];

  return prisma.dataSource.create({
    data: {
      workspaceId,
      connectionId: connection.id,
      type: 'sql',
      name: 'POS Daily Sales Export',
      query:
        'SELECT product_name, sale_date, revenue, units, cost FROM daily_sales WHERE sale_date >= DATEADD(day, -1, CAST(GETDATE() AS date))',
      entityColumn: 'product_name',
      entityType: 'product',
      timestampColumn: 'sale_date',
      aggregationLevel: 'daily',
      signalColumns,
      lastRunAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      lastRunStatus: 'success',
      lastRunMessage: '17 products · 17 rows ingested',
      scheduleFrequency: null,
    },
  });
}

async function seedFakeFileSource(workspaceId: string) {
  const existing = await prisma.dataSource.findFirst({ where: { workspaceId, name: 'Weekly Inventory Count' } });
  if (existing) return existing;

  const uploadedFile = await prisma.uploadedFile.create({
    data: {
      workspaceId,
      filename: 'inventory_snapshot.xlsx',
      data: Buffer.from('demo placeholder workbook — not a real .xlsx file'),
      sheets: [
        { name: 'Stock', columns: ['product_name', 'stock_units', 'stock_weight_kg', 'reorder_threshold'], rowCount: PRODUCTS.length },
      ],
    },
  });

  const signalColumns: Prisma.InputJsonValue = [
    { column: 'stock_units', signal: 'stock_units', unit: 'units' },
    { column: 'stock_weight_kg', signal: 'stock_weight', unit: 'kg' },
    { column: 'reorder_threshold', signal: 'reorder_threshold', unit: 'units' },
  ];

  return prisma.dataSource.create({
    data: {
      workspaceId,
      type: 'file',
      name: 'Weekly Inventory Count',
      fileId: uploadedFile.id,
      sheetName: 'Stock',
      headerRow: 0,
      entityColumn: 'product_name',
      entityType: 'product',
      aggregationLevel: 'static',
      signalColumns,
      lastRunAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
      lastRunStatus: 'success',
      lastRunMessage: `${PRODUCTS.length} products updated`,
      scheduleFrequency: null,
    },
  });
}

async function main() {
  console.log('Seeding demo account and workspace...');

  const user = await upsertDemoUser();
  const workspace = await upsertDemoWorkspace(user.id);
  console.log(`Workspace: ${workspace.name} (${workspace.id})`);

  // Signals
  const salesSignal = await upsertSignal(workspace.id, 'sales_amount', 'USD', 'daily');
  const unitsSignal = await upsertSignal(workspace.id, 'units_sold', 'units', 'daily');
  const costSignal = await upsertSignal(workspace.id, 'cost_of_goods', 'USD', 'daily');
  const stockUnitsSignal = await upsertSignal(workspace.id, 'stock_units', 'units', 'static');
  const stockWeightSignal = await upsertSignal(workspace.id, 'stock_weight', 'kg', 'static');
  const reorderSignal = await upsertSignal(workspace.id, 'reorder_threshold', 'units', 'static');

  await prisma.workspace.update({
    where: { id: workspace.id },
    data: {
      stockUnitsSignalId: stockUnitsSignal.id,
      stockWeightSignalId: stockWeightSignal.id,
      reorderThresholdSignalId: reorderSignal.id,
    },
  });

  // Entities: categories + products, linked into a hierarchy
  const categoryEntities: Record<string, { id: string }> = {};
  for (const category of CATEGORIES) {
    categoryEntities[category] = await upsertEntity(workspace.id, 'category', category);
  }

  const productEntities: Record<string, { id: string }> = {};
  for (const product of PRODUCTS) {
    productEntities[product.name] = await upsertEntity(workspace.id, 'product', product.name);
  }

  const hierarchy = await prisma.hierarchy.upsert({
    where: { workspaceId_name: { workspaceId: workspace.id, name: HIERARCHY_NAME } },
    create: { workspaceId: workspace.id, name: HIERARCHY_NAME },
    update: {},
  });

  for (const category of CATEGORIES) {
    await prisma.hierarchyNode.upsert({
      where: { hierarchyId_entityId: { hierarchyId: hierarchy.id, entityId: categoryEntities[category].id } },
      create: { hierarchyId: hierarchy.id, entityId: categoryEntities[category].id, parentEntityId: null },
      update: { parentEntityId: null },
    });
  }
  for (const product of PRODUCTS) {
    await prisma.hierarchyNode.upsert({
      where: { hierarchyId_entityId: { hierarchyId: hierarchy.id, entityId: productEntities[product.name].id } },
      create: {
        hierarchyId: hierarchy.id,
        entityId: productEntities[product.name].id,
        parentEntityId: categoryEntities[product.category].id,
      },
      update: { parentEntityId: categoryEntities[product.category].id },
    });
  }
  console.log(`Hierarchy: ${CATEGORIES.length} categories, ${PRODUCTS.length} products`);

  const manualSource = await getOrCreateManualSource(workspace.id);

  // Static values: current stock snapshot, with two products under their
  // own reorder threshold so "low stock" shows up in the Inventory dashboard.
  for (const product of PRODUCTS) {
    const entityId = productEntities[product.name].id;
    const reorderThreshold = randomInt(15, 40);
    const stockUnits = LOW_STOCK_PRODUCTS.has(product.name)
      ? randomInt(1, reorderThreshold - 1)
      : randomInt(reorderThreshold + 5, reorderThreshold + 120);

    await prisma.staticValue.upsert({
      where: { entityId_signalId: { entityId, signalId: stockUnitsSignal.id } },
      create: { entityId, signalId: stockUnitsSignal.id, value: String(stockUnits), sourceId: manualSource.id },
      update: {},
    });
    await prisma.staticValue.upsert({
      where: { entityId_signalId: { entityId, signalId: reorderSignal.id } },
      create: { entityId, signalId: reorderSignal.id, value: String(reorderThreshold), sourceId: manualSource.id },
      update: {},
    });
    if (product.hasWeight) {
      const stockWeight = round2(randomInt(5, 40) + Math.random());
      await prisma.staticValue.upsert({
        where: { entityId_signalId: { entityId, signalId: stockWeightSignal.id } },
        create: { entityId, signalId: stockWeightSignal.id, value: String(stockWeight), sourceId: manualSource.id },
        update: {},
      });
    }
  }
  console.log('Static inventory snapshot seeded.');

  // Daily values: sales_amount / units_sold / cost_of_goods per product per
  // day, with weekday seasonality and a gentle upward trend toward "today".
  const dailyRows: Prisma.DailyValueCreateManyInput[] = [];
  const today = new Date();
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());

  for (const product of PRODUCTS) {
    const entityId = productEntities[product.name].id;
    for (let daysAgo = 0; daysAgo < DAYS_OF_HISTORY; daysAgo++) {
      const dateMs = todayUtc - daysAgo * 24 * 60 * 60 * 1000;
      const date = new Date(dateMs);
      const weekday = date.getUTCDay(); // 0 = Sunday
      const weekdayMult = weekday === 0 || weekday === 6 ? 1.35 : weekday === 5 ? 1.15 : 1.0;
      const trendMult = 1 + ((DAYS_OF_HISTORY - 1 - daysAgo) / (DAYS_OF_HISTORY - 1)) * 0.2;
      const noise = 0.85 + Math.random() * 0.3;

      const units = Math.max(0, Math.round(product.baseVolume * weekdayMult * trendMult * noise));
      const priceNoise = 0.95 + Math.random() * 0.1;
      const revenue = round2(units * product.basePrice * priceNoise);
      const cogsRatio = 0.32 + Math.random() * 0.08;
      const cost = round2(revenue * cogsRatio);

      dailyRows.push({ entityId, signalId: unitsSignal.id, date, value: units, sourceId: manualSource.id });
      dailyRows.push({ entityId, signalId: salesSignal.id, date, value: revenue, sourceId: manualSource.id });
      dailyRows.push({ entityId, signalId: costSignal.id, date, value: cost, sourceId: manualSource.id });
    }
  }

  const CHUNK_SIZE = 2000;
  let inserted = 0;
  for (let i = 0; i < dailyRows.length; i += CHUNK_SIZE) {
    const chunk = dailyRows.slice(i, i + CHUNK_SIZE);
    const result = await prisma.dailyValue.createMany({ data: chunk, skipDuplicates: true });
    inserted += result.count;
  }
  console.log(`Daily values: ${inserted} inserted (of ${dailyRows.length} generated, duplicates skipped on re-run).`);

  // Fake, never-actually-run, unscheduled sources — visible on the Sources
  // and Workflows pages to show off both source types without needing real
  // external connectivity.
  await seedFakeSqlSource(workspace.id, { salesSignal, unitsSignal, costSignal });
  await seedFakeFileSource(workspace.id);
  console.log('Fake SQL + file sources seeded (unscheduled).');

  // Saved views
  const savedViews: { name: string; config: Prisma.InputJsonValue }[] = [
    {
      name: 'Revenue — Last 90 Days',
      config: {
        mode: 'timeseries',
        signalId: salesSignal.id,
        preset: 'last90',
        period: 'week',
        method: 'sum',
        cumulative: false,
        groupByEntity: false,
        viewMode: 'chart',
        chartType: 'line',
      },
    },
    {
      name: 'Units Sold by Product',
      config: {
        mode: 'timeseries',
        signalId: unitsSignal.id,
        preset: 'last30',
        period: 'day',
        method: 'sum',
        cumulative: false,
        groupByEntity: true,
        viewMode: 'chart',
        chartType: 'bar',
      },
    },
    {
      name: 'Current Inventory Snapshot',
      config: { mode: 'static', staticEntityType: 'product' },
    },
  ];

  for (const view of savedViews) {
    const existing = await prisma.savedView.findFirst({ where: { workspaceId: workspace.id, name: view.name } });
    if (!existing) {
      await prisma.savedView.create({ data: { workspaceId: workspace.id, name: view.name, config: view.config } });
    }
  }
  console.log(`Saved views: ${savedViews.length} ensured.`);

  console.log('\nDone. Demo login:');
  console.log(`  email:    ${DEMO_EMAIL}`);
  console.log(`  password: ${DEMO_PASSWORD}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
