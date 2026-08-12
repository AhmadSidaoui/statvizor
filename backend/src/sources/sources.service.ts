import { randomUUID } from 'crypto';
import { createContext, Script } from 'vm';
import { BadRequestException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { ConnectionsService } from '../connections/connections.service';
import { FilesService } from '../files/files.service';
import { decryptSecret } from '../common/crypto.util';
import { openPool } from '../common/mssql.util';
import { chunk } from '../common/collection.util';
import { CreateSourceDto, SignalColumnDto } from './dto/create-source.dto';
import { UpdateSourceDto } from './dto/update-source.dto';
import { UpdateScheduleDto } from './dto/update-schedule.dto';
import { computeNextRun } from './schedule.util';

const INSERT_BATCH_SIZE = 5000;
const STALE_RUN_MS = 10 * 60 * 1000;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

type RunStage = 'connecting' | 'fetching' | 'mapping' | 'writing' | 'queued';

// A "date" bound is user-picked (a plain <input type="date">), so it's
// validated against a strict format before being interpolated — unlike an
// "expression" bound, which is deliberately raw SQL the source owner wrote
// themselves, no different in trust level from the rest of `query`.
function renderQueryBound(mode: string | null, value: string | null): string | null {
  if (!mode || !value) return null;
  if (mode === 'expression') return value;
  if (mode === 'date') {
    if (!ISO_DATE_RE.test(value)) {
      throw new BadRequestException(`Invalid date bound "${value}" — expected YYYY-MM-DD`);
    }
    return `'${value}'`;
  }
  throw new BadRequestException(`Unknown query bound mode "${mode}"`);
}

// Substitutes {{startDate}}/{{endDate}} in a source's stored query text with
// its configured bounds, re-rendered fresh on every run (agent-managed or
// direct) — a source with no placeholders in its query is unaffected.
function renderSourceQuery(source: {
  query: string | null;
  queryStartMode: string | null;
  queryStartValue: string | null;
  queryEndMode: string | null;
  queryEndValue: string | null;
}): string {
  if (!source.query) return '';
  const start = renderQueryBound(source.queryStartMode, source.queryStartValue);
  const end = renderQueryBound(source.queryEndMode, source.queryEndValue);
  let rendered = source.query;
  if (start !== null) rendered = rendered.split('{{startDate}}').join(start);
  if (end !== null) rendered = rendered.split('{{endDate}}').join(end);
  return rendered;
}

// Fixed synthetic column names formula-type sources feed through the exact
// same ingestRows() path every sql/file source uses — there's no real sheet
// or query result to name columns after, so these are just internal constants.
const FORMULA_ENTITY_COLUMN = 'entity';
const FORMULA_TIMESTAMP_COLUMN = 'when';
const FORMULA_RESULT_COLUMN = 'result';

const SIGNAL_REF_RE = /signal\(\s*(['"])([^'"]+)\1\s*\)/g;

// Every signal code a formula reads via signal('code') — determines which
// signals' values need to be loaded before the formula can be evaluated.
function extractSignalReferences(formula: string): string[] {
  const names = new Set<string>();
  SIGNAL_REF_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SIGNAL_REF_RE.exec(formula))) {
    names.add(match[2]);
  }
  return Array.from(names);
}

// Evaluates a formula against one entity+date's already-loaded signal values.
// Node's `vm` module isolates variable scope but is not a hard security
// sandbox (a sufficiently adversarial script can still escape it) — fine for
// formulas a workspace's own admin wrote, not for arbitrary untrusted input.
function evaluateFormula(formula: string, values: Record<string, number>): number {
  const context = createContext({
    signal: (code: string) => {
      if (!(code in values)) throw new Error(`Unknown signal "${code}"`);
      return values[code];
    },
    Math,
  });
  let result: unknown;
  try {
    result = new Script(formula).runInContext(context, { timeout: 200 });
  } catch (err) {
    throw new BadRequestException(
      `Formula error: ${err instanceof Error ? err.message : 'could not evaluate'}`,
    );
  }
  if (typeof result !== 'number' || !Number.isFinite(result)) {
    throw new BadRequestException('Formula must evaluate to a finite number');
  }
  return result;
}

@Injectable()
export class SourcesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workspacesService: WorkspacesService,
    private readonly connectionsService: ConnectionsService,
    private readonly filesService: FilesService,
  ) {}

  // All three hierarchy-mapping fields travel together — a partial mapping
  // (e.g. a column but no hierarchy picked) can't do anything useful and
  // usually means the form wasn't finished, so it's rejected rather than
  // silently ignored.
  private async validateHierarchyMapping(
    workspaceId: string,
    dto: { parentEntityColumn?: string; parentEntityType?: string; hierarchyId?: string },
  ) {
    const fields = [dto.parentEntityColumn, dto.parentEntityType, dto.hierarchyId];
    const setCount = fields.filter((f) => f !== undefined && f !== '').length;
    if (setCount === 0) return;
    if (setCount < 3) {
      throw new BadRequestException(
        'Hierarchy mapping needs a parent column, a parent entity type, and a hierarchy — all three or none',
      );
    }
    const hierarchy = await this.prisma.hierarchy.findUnique({ where: { id: dto.hierarchyId } });
    if (!hierarchy || hierarchy.workspaceId !== workspaceId) {
      throw new BadRequestException('Hierarchy not found');
    }
  }

  async create(userId: string, workspaceId: string, dto: CreateSourceDto) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    await this.validateHierarchyMapping(workspaceId, dto);

    if (dto.type === 'sql') {
      if (!dto.connectionId || !dto.query) {
        throw new BadRequestException('SQL sources require connectionId and query');
      }
      if (!dto.entityColumn) {
        throw new BadRequestException('entityColumn is required');
      }
      // Confirms the connection exists and belongs to this same workspace.
      await this.connectionsService.findOwned(userId, workspaceId, dto.connectionId);

      return this.prisma.dataSource.create({
        data: {
          workspaceId,
          type: 'sql',
          connectionId: dto.connectionId,
          query: dto.query,
          queryStartMode: dto.queryStartMode ?? null,
          queryStartValue: dto.queryStartValue ?? null,
          queryEndMode: dto.queryEndMode ?? null,
          queryEndValue: dto.queryEndValue ?? null,
          name: dto.name,
          entityColumn: dto.entityColumn,
          entityType: dto.entityType,
          timestampColumn: dto.timestampColumn,
          aggregationLevel: dto.aggregationLevel,
          signalColumns: dto.signalColumns as unknown as Prisma.InputJsonValue,
          parentEntityColumn: dto.parentEntityColumn || null,
          parentEntityType: dto.parentEntityType || null,
          hierarchyId: dto.hierarchyId || null,
        },
      });
    }

    if (dto.type === 'formula') {
      if (!dto.formula) {
        throw new BadRequestException('Formula sources require a formula');
      }
      if (extractSignalReferences(dto.formula).length === 0) {
        throw new BadRequestException("Formula must reference at least one signal, e.g. signal('quantity')");
      }
      if (dto.signalColumns.length !== 1) {
        throw new BadRequestException('Formula sources write to exactly one target signal');
      }

      return this.prisma.dataSource.create({
        data: {
          workspaceId,
          type: 'formula',
          formula: dto.formula,
          name: dto.name,
          entityColumn: FORMULA_ENTITY_COLUMN,
          entityType: dto.entityType,
          timestampColumn: FORMULA_TIMESTAMP_COLUMN,
          aggregationLevel: dto.aggregationLevel,
          signalColumns: dto.signalColumns as unknown as Prisma.InputJsonValue,
        },
      });
    }

    if (!dto.fileId || !dto.sheetName) {
      throw new BadRequestException('File sources require fileId and sheetName');
    }
    if (!dto.entityColumn) {
      throw new BadRequestException('entityColumn is required');
    }
    // Confirms the file exists and belongs to this same workspace.
    await this.filesService.getOwnedFile(userId, workspaceId, dto.fileId);

    return this.prisma.dataSource.create({
      data: {
        workspaceId,
        type: 'file',
        fileId: dto.fileId,
        sheetName: dto.sheetName,
        headerRow: dto.headerRow ?? 0,
        name: dto.name,
        entityColumn: dto.entityColumn,
        entityType: dto.entityType,
        timestampColumn: dto.timestampColumn,
        aggregationLevel: dto.aggregationLevel,
        signalColumns: dto.signalColumns as unknown as Prisma.InputJsonValue,
        parentEntityColumn: dto.parentEntityColumn || null,
        parentEntityType: dto.parentEntityType || null,
        hierarchyId: dto.hierarchyId || null,
      },
    });
  }

  async findAllForWorkspace(userId: string, workspaceId: string) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    return this.prisma.dataSource.findMany({ where: { workspaceId }, orderBy: { createdAt: 'desc' } });
  }

  private async findOwnedSource(userId: string, workspaceId: string, sourceId: string) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    const source = await this.prisma.dataSource.findUnique({ where: { id: sourceId } });
    if (!source || source.workspaceId !== workspaceId) {
      throw new NotFoundException('Source not found');
    }
    return source;
  }

  async findOne(userId: string, workspaceId: string, sourceId: string) {
    return this.findOwnedSource(userId, workspaceId, sourceId);
  }

  async update(userId: string, workspaceId: string, sourceId: string, dto: UpdateSourceDto) {
    const source = await this.findOwnedSource(userId, workspaceId, sourceId);

    // Validate against the *merged* result (existing + incoming), not the
    // DTO in isolation — a PATCH that only touches one of the three
    // hierarchy-mapping fields should still be checked against whatever the
    // other two already are on the source, and an empty string clears a field.
    const mergedHierarchyMapping = {
      parentEntityColumn: dto.parentEntityColumn !== undefined ? dto.parentEntityColumn : (source.parentEntityColumn ?? undefined),
      parentEntityType: dto.parentEntityType !== undefined ? dto.parentEntityType : (source.parentEntityType ?? undefined),
      hierarchyId: dto.hierarchyId !== undefined ? dto.hierarchyId : (source.hierarchyId ?? undefined),
    };
    await this.validateHierarchyMapping(workspaceId, mergedHierarchyMapping);

    const targetType = dto.type ?? source.type;
    if (targetType === 'sql') {
      const connectionId = dto.connectionId ?? source.connectionId;
      const query = dto.query ?? source.query;
      if (!connectionId || !query) {
        throw new BadRequestException('SQL sources require connectionId and query');
      }
      if (dto.connectionId) {
        // Confirms the (possibly new) connection exists and belongs to this same workspace.
        await this.connectionsService.findOwned(userId, workspaceId, dto.connectionId);
      }
    } else if (targetType === 'formula') {
      const formula = dto.formula ?? source.formula;
      if (!formula) {
        throw new BadRequestException('Formula sources require a formula');
      }
      if (extractSignalReferences(formula).length === 0) {
        throw new BadRequestException("Formula must reference at least one signal, e.g. signal('quantity')");
      }
      const signalColumns = dto.signalColumns ?? (source.signalColumns as unknown as SignalColumnDto[]);
      if (!signalColumns || signalColumns.length !== 1) {
        throw new BadRequestException('Formula sources write to exactly one target signal');
      }
    } else {
      const fileId = dto.fileId ?? source.fileId;
      const sheetName = dto.sheetName ?? source.sheetName;
      if (!fileId || !sheetName) {
        throw new BadRequestException('File sources require fileId and sheetName');
      }
      if (dto.fileId) {
        await this.filesService.getOwnedFile(userId, workspaceId, dto.fileId);
      }
    }

    return this.prisma.dataSource.update({
      where: { id: sourceId },
      data: {
        ...(dto.name !== undefined && { name: dto.name }),
        ...(dto.type !== undefined && { type: dto.type }),
        ...(dto.connectionId !== undefined && { connectionId: dto.connectionId }),
        ...(dto.query !== undefined && { query: dto.query }),
        ...(dto.formula !== undefined && { formula: dto.formula }),
        ...(dto.queryStartMode !== undefined && { queryStartMode: dto.queryStartMode || null }),
        ...(dto.queryStartValue !== undefined && { queryStartValue: dto.queryStartValue || null }),
        ...(dto.queryEndMode !== undefined && { queryEndMode: dto.queryEndMode || null }),
        ...(dto.queryEndValue !== undefined && { queryEndValue: dto.queryEndValue || null }),
        ...(dto.fileId !== undefined && { fileId: dto.fileId }),
        ...(dto.sheetName !== undefined && { sheetName: dto.sheetName }),
        ...(dto.headerRow !== undefined && { headerRow: dto.headerRow }),
        ...(dto.entityColumn !== undefined && { entityColumn: dto.entityColumn }),
        ...(dto.entityType !== undefined && { entityType: dto.entityType }),
        ...(dto.timestampColumn !== undefined && { timestampColumn: dto.timestampColumn }),
        ...(dto.aggregationLevel !== undefined && { aggregationLevel: dto.aggregationLevel }),
        ...(dto.signalColumns !== undefined && {
          signalColumns: dto.signalColumns as unknown as Prisma.InputJsonValue,
        }),
        ...(dto.parentEntityColumn !== undefined && { parentEntityColumn: dto.parentEntityColumn || null }),
        ...(dto.parentEntityType !== undefined && { parentEntityType: dto.parentEntityType || null }),
        ...(dto.hierarchyId !== undefined && { hierarchyId: dto.hierarchyId || null }),
      },
    });
  }

  async remove(userId: string, workspaceId: string, sourceId: string) {
    await this.findOwnedSource(userId, workspaceId, sourceId);
    // Deleting is owner-only — a restricted "member" can create/edit/run
    // sources but not remove them.
    await this.workspacesService.assertOwner(userId, workspaceId);
    await this.prisma.dataSource.delete({ where: { id: sourceId } });
    return { deleted: true };
  }

  // Sets or clears a source's recurring auto-run schedule (Workflows page).
  // `dto.frequency === null` clears it; a real frequency (re)computes nextRunAt
  // from now, so changing the schedule always lands on the next matching slot
  // rather than possibly firing immediately against a stale prior nextRunAt.
  async updateSchedule(userId: string, workspaceId: string, sourceId: string, dto: UpdateScheduleDto) {
    await this.findOwnedSource(userId, workspaceId, sourceId);

    if (dto.frequency === null) {
      return this.prisma.dataSource.update({
        where: { id: sourceId },
        data: {
          scheduleFrequency: null,
          scheduleHour: null,
          scheduleDayOfWeek: null,
          scheduleDayOfMonth: null,
          nextRunAt: null,
        },
      });
    }

    if (dto.frequency === undefined) {
      throw new BadRequestException('frequency is required (or null to clear the schedule)');
    }

    const hour = dto.hour ?? 0;
    const dayOfWeek = dto.frequency === 'weekly' ? (dto.dayOfWeek ?? 0) : null;
    const dayOfMonth = dto.frequency === 'monthly' ? (dto.dayOfMonth ?? 1) : null;
    const nextRunAt = computeNextRun(dto.frequency, hour, dayOfWeek, dayOfMonth, new Date());

    return this.prisma.dataSource.update({
      where: { id: sourceId },
      data: {
        scheduleFrequency: dto.frequency,
        scheduleHour: hour,
        scheduleDayOfWeek: dayOfWeek,
        scheduleDayOfMonth: dayOfMonth,
        nextRunAt,
      },
    });
  }

  private async setStage(sourceId: string, stage: RunStage) {
    await this.prisma.dataSource.update({ where: { id: sourceId }, data: { runStage: stage } });
  }

  async run(userId: string, workspaceId: string, sourceId: string) {
    const source = await this.findOwnedSource(userId, workspaceId, sourceId);

    if (source.lastRunStatus === 'running') {
      const startedAt = source.runStartedAt?.getTime() ?? 0;
      if (Date.now() - startedAt < STALE_RUN_MS) {
        throw new BadRequestException('A run is already in progress for this source');
      }
    }

    // An sql-type source whose connection is agent-managed never has its
    // query run by this backend process at all — it's queued instead, and a
    // matching agent (polling getNextAgentJob) picks it up and reports back
    // via submitAgentResult, which finishes the run through the exact same
    // finishRun/failRun path a direct connection uses.
    let isAgentManaged = false;
    if (source.type === 'sql' && source.connectionId) {
      const connection = await this.connectionsService.findOwned(userId, workspaceId, source.connectionId);
      isAgentManaged = connection.executionMode === 'agent';
    }

    await this.prisma.dataSource.update({
      where: { id: source.id },
      data: {
        lastRunStatus: 'running',
        runStage: isAgentManaged ? 'queued' : 'connecting',
        runStartedAt: new Date(),
        lastRunMessage: isAgentManaged ? 'Waiting for the agent to pick this up' : null,
      },
    });

    if (!isAgentManaged) {
      this.executeRun(userId, workspaceId, source).catch(() => undefined);
    }

    return { started: true as const, queued: isAgentManaged };
  }

  private async executeRun(
    userId: string,
    workspaceId: string,
    source: Awaited<ReturnType<SourcesService['findOwnedSource']>>,
  ) {
    try {
      let rows: Record<string, unknown>[];
      if (source.type === 'sql') {
        rows = await this.fetchSqlRows(userId, workspaceId, source, () => this.setStage(source.id, 'fetching'));
      } else if (source.type === 'formula') {
        await this.setStage(source.id, 'fetching');
        rows = await this.computeFormulaRows(workspaceId, source);
      } else {
        await this.setStage(source.id, 'fetching');
        rows = await this.fetchFileRows(userId, workspaceId, source);
      }

      await this.finishRun(workspaceId, source, rows);
    } catch (err) {
      await this.failRun(source.id, err);
    }
  }

  private async finishRun(
    workspaceId: string,
    source: Parameters<SourcesService['ingestRows']>[1] & { id: string },
    rows: Record<string, unknown>[],
  ) {
    await this.setStage(source.id, 'mapping');

    const result = await this.ingestRows(workspaceId, source, rows, () => this.setStage(source.id, 'writing'));

    await this.prisma.dataSource.update({
      where: { id: source.id },
      data: {
        lastRunAt: new Date(),
        lastRunStatus: 'success',
        lastRunMessage: result.message,
        runStage: null,
      },
    });
  }

  private async failRun(sourceId: string, err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    // Deliberately leave runStage as whatever it was when the error hit —
    // the Workflows pipeline graph uses it to show which stage failed.
    // It's overwritten fresh the next time this source runs (run() always
    // sets it back to 'connecting'/'queued' at the start), so nothing goes stale.
    await this.prisma.dataSource.update({
      where: { id: sourceId },
      data: { lastRunAt: new Date(), lastRunStatus: 'failed', lastRunMessage: message },
    });
  }

  // --- Agent-facing (bearer-token authenticated, no user session) ---

  // Finds the oldest source still waiting on this agent's connection, if any.
  // Deliberately returns the query text but never SQL Server credentials —
  // the agent is configured with its own local copy of those, so a leaked
  // agent token can trigger/read query results but never learn the DB password.
  async getNextAgentJob(token: string) {
    const connection = await this.connectionsService.findByAgentToken(token);
    const source = await this.prisma.dataSource.findFirst({
      where: { connectionId: connection.id, type: 'sql', runStage: 'queued' },
      orderBy: { runStartedAt: 'asc' },
    });
    if (!source) return { job: null };
    return { job: { sourceId: source.id, name: source.name, query: renderSourceQuery(source) } };
  }

  async submitAgentResult(
    token: string,
    sourceId: string,
    payload: { rows?: Record<string, unknown>[]; error?: string },
  ) {
    const connection = await this.connectionsService.findByAgentToken(token);
    const source = await this.prisma.dataSource.findUnique({ where: { id: sourceId } });
    if (!source || source.connectionId !== connection.id) {
      throw new UnauthorizedException('This source does not belong to the connection for this agent token');
    }
    if (source.runStage !== 'queued') {
      throw new BadRequestException('This source is not currently awaiting an agent result');
    }

    if (payload.error !== undefined) {
      await this.failRun(source.id, new Error(payload.error));
      return { received: true as const };
    }

    try {
      await this.finishRun(source.workspaceId, source, payload.rows ?? []);
    } catch (err) {
      await this.failRun(source.id, err);
    }
    return { received: true as const };
  }

  private async fetchSqlRows(
    userId: string,
    workspaceId: string,
    source: {
      connectionId: string | null;
      query: string | null;
      queryStartMode: string | null;
      queryStartValue: string | null;
      queryEndMode: string | null;
      queryEndValue: string | null;
    },
    onConnected?: () => Promise<void>,
  ): Promise<Record<string, unknown>[]> {
    if (!source.connectionId || !source.query) {
      throw new BadRequestException('This source is missing its connection or query');
    }
    const connection = await this.connectionsService.findOwned(userId, workspaceId, source.connectionId);
    const pool = await openPool({
      host: connection.host,
      port: connection.port,
      database: connection.database,
      username: connection.username,
      password: decryptSecret(connection.encryptedPassword),
      encrypt: connection.encryptOption,
      trustServerCertificate: connection.trustServerCertificate,
    });
    try {
      await onConnected?.();
      const result = await pool.request().query<Record<string, unknown>>(renderSourceQuery(source));
      return result.recordset;
    } finally {
      await pool.close().catch(() => undefined);
    }
  }

  private async fetchFileRows(
    userId: string,
    workspaceId: string,
    source: { fileId: string | null; sheetName: string | null; headerRow: number },
  ): Promise<Record<string, unknown>[]> {
    if (!source.fileId || !source.sheetName) {
      throw new BadRequestException('This source is missing its file or sheet');
    }
    const file = await this.filesService.getOwnedFile(userId, workspaceId, source.fileId);
    return this.filesService.parseSheetRows(Buffer.from(file.data), source.sheetName, source.headerRow);
  }

  // Builds synthetic rows for a formula-type source, shaped exactly like a
  // sql/file source's rows so they flow through the same ingestRows() upsert
  // path. Evaluates the formula once per (entity, date) that has a value for
  // every signal it references — an entity/date missing even one referenced
  // signal is silently skipped (nothing to compute yet), not an error.
  private async computeFormulaRows(
    workspaceId: string,
    source: { formula: string | null; entityType: string },
  ): Promise<Record<string, unknown>[]> {
    if (!source.formula) {
      throw new BadRequestException('This source is missing its formula');
    }
    const referencedNames = extractSignalReferences(source.formula);
    if (referencedNames.length === 0) {
      throw new BadRequestException("Formula must reference at least one signal, e.g. signal('quantity')");
    }

    const referencedSignals = await this.prisma.signal.findMany({
      where: { workspaceId, name: { in: referencedNames } },
    });
    const signalIdToName = new Map(referencedSignals.map((s) => [s.id, s.name]));
    const missing = referencedNames.filter((n) => !referencedSignals.some((s) => s.name === n));
    if (missing.length > 0) {
      throw new BadRequestException(`Formula references unknown signal(s): ${missing.join(', ')}`);
    }

    const values = await this.prisma.dailyValue.findMany({
      where: {
        signalId: { in: Array.from(signalIdToName.keys()) },
        entity: { workspaceId, type: source.entityType },
      },
      include: { entity: true },
    });

    const groups = new Map<string, { entityName: string; when: Date; values: Record<string, number> }>();
    for (const v of values) {
      const key = `${v.entityId}:${v.date.getTime()}`;
      let group = groups.get(key);
      if (!group) {
        group = { entityName: v.entity.name, when: v.date, values: {} };
        groups.set(key, group);
      }
      group.values[signalIdToName.get(v.signalId)!] = v.value;
    }

    const rows: Record<string, unknown>[] = [];
    let firstError: string | null = null;
    for (const group of groups.values()) {
      if (referencedNames.some((n) => !(n in group.values))) continue;
      try {
        const result = evaluateFormula(source.formula, group.values);
        rows.push({
          [FORMULA_ENTITY_COLUMN]: group.entityName,
          [FORMULA_TIMESTAMP_COLUMN]: group.when,
          [FORMULA_RESULT_COLUMN]: result,
        });
      } catch (err) {
        firstError ??= err instanceof Error ? err.message : 'evaluation error';
      }
    }

    if (rows.length === 0) {
      throw new BadRequestException(
        firstError ??
          `No "${source.entityType}" entity has a value for every referenced signal (${referencedNames.join(', ')}) on the same date yet`,
      );
    }
    return rows;
  }

  private async ingestRows(
    workspaceId: string,
    source: {
      id: string;
      entityColumn: string;
      entityType: string;
      timestampColumn: string | null;
      aggregationLevel: string;
      signalColumns: Prisma.JsonValue;
      parentEntityColumn: string | null;
      parentEntityType: string | null;
      hierarchyId: string | null;
    },
    rows: Record<string, unknown>[],
    onWriting?: () => Promise<void>,
  ) {
    const signalColumns = source.signalColumns as unknown as SignalColumnDto[];

    if (source.aggregationLevel === 'static') {
      const entityNames = Array.from(
        new Set(rows.map((r) => String(r[source.entityColumn])).filter((n) => n && n !== 'null')),
      );
      const entityMap = await this.resolveEntityIds(workspaceId, source.entityType, entityNames);
      const signalMap = await this.resolveSignalIds(workspaceId, signalColumns, source.aggregationLevel);
      await this.applyHierarchyMapping(workspaceId, source, rows, entityMap);
      return this.ingestStaticRows(source, rows, entityMap, signalMap, entityNames.length, onWriting);
    }

    const isDaily = source.aggregationLevel === 'daily';
    const rawValueRows: { entityName: string; entityId?: string; signal: SignalColumnDto; when: Date; value: number }[] =
      [];
    // Counts rows that aren't real records at all (title banners, embedded
    // summary/total rows, blank padding rows) so a bad column mapping (e.g.
    // a "date" column that's only filled on the first row of each day) shows
    // up as a visible skip count instead of a silently tiny import.
    let skippedRows = 0;
    for (const row of rows) {
      const entityName = String(row[source.entityColumn]);
      // Non-static sources are validated (create/update DTOs) to always have a timestampColumn.
      const rawTimestamp = row[source.timestampColumn!];
      // A blank cell must be treated as "no timestamp", not parsed — new
      // Date(null) coerces to the Unix epoch (a "valid" date that passes the
      // NaN check below) instead of failing, which would otherwise silently
      // misdate a real row to 1970-01-01 rather than skip it. This is exactly
      // what a sparsely-filled column (e.g. a "date" cell only present on the
      // first row of each day, blank on the rest) hits on every blank row.
      const when =
        rawTimestamp === null || rawTimestamp === undefined || rawTimestamp === ''
          ? null
          : rawTimestamp instanceof Date
            ? rawTimestamp
            : new Date(rawTimestamp as string | number);
      if (!entityName || entityName === 'null' || !when || Number.isNaN(when.getTime())) {
        skippedRows += 1;
        continue;
      }
      for (const sc of signalColumns) {
        const raw = row[sc.column];
        if (raw === null || raw === undefined) continue;
        const value = Number(raw);
        if (Number.isNaN(value)) continue;
        rawValueRows.push({ entityName, signal: sc, when, value });
      }
    }

    const entityNames = Array.from(new Set(rawValueRows.map((r) => r.entityName)));
    const entityMap = await this.resolveEntityIds(workspaceId, source.entityType, entityNames);
    const signalMap = await this.resolveSignalIds(workspaceId, signalColumns, source.aggregationLevel);
    await this.applyHierarchyMapping(workspaceId, source, rows, entityMap);

    const valueRows: { entityId: string; signalId: string; when: Date; value: number }[] = [];
    for (const r of rawValueRows) {
      const entityId = entityMap.get(r.entityName);
      if (!entityId) continue;
      // DailyValue.date is a @db.Date column — floor to the UTC calendar day
      // here so two sales of the same product at different times of the same
      // day (e.g. a timestamp column with full time-of-day precision, like a
      // per-transaction log) land on the same key below instead of each
      // trying to claim their own row and colliding on the unique index.
      const when = isDaily ? new Date(Date.UTC(r.when.getUTCFullYear(), r.when.getUTCMonth(), r.when.getUTCDate())) : r.when;
      valueRows.push({ entityId, signalId: signalMap.get(r.signal.signal)!, when, value: r.value });
    }

    // Two source rows can legitimately map to the same entity+signal+timestamp
    // (e.g. a query grouped by an extra dimension we don't model, like currency,
    // producing separate rows for the same item/date; or, for daily sources,
    // several transactions for the same product on the same day) — collapse
    // them by summing, instead of letting DailyValue/HighFrequencyValue's
    // unique index reject the second row and fail the whole run.
    const merged = new Map<string, { entityId: string; signalId: string; when: Date; value: number }>();
    for (const r of valueRows) {
      const key = `${r.entityId}:${r.signalId}:${r.when.getTime()}`;
      const existing = merged.get(key);
      if (existing) existing.value += r.value;
      else merged.set(key, { ...r });
    }
    const mergedRows = Array.from(merged.values());

    // Overwrite exactly what this run re-supplies — the same entity + signal
    // + timestamp as an existing row — and never anything else. This is a
    // true per-row upsert (INSERT ... ON CONFLICT DO UPDATE) on DailyValue/
    // HighFrequencyValue's own (entityId, signalId, date|timestamp) unique
    // constraint, not a delete-a-range-then-insert: a query that only ever
    // covers "today" can never touch yesterday's value for some other
    // entity, and even within a date range it returns, an entity the query
    // happens to omit keeps whatever value it already had — nothing is ever
    // deleted, only ever replaced key-for-key.
    let minWhen: Date | null = null;
    let maxWhen: Date | null = null;
    for (const r of mergedRows) {
      if (!minWhen || r.when < minWhen) minWhen = r.when;
      if (!maxWhen || r.when > maxWhen) maxWhen = r.when;
    }

    await onWriting?.();
    const batches = chunk(mergedRows, INSERT_BATCH_SIZE);
    const timeColumn = isDaily ? 'date' : 'timestamp';
    const table = isDaily ? 'DailyValue' : 'HighFrequencyValue';
    for (const batch of batches) {
      if (batch.length === 0) continue;
      const valuesSql = Prisma.join(
        batch.map(
          (r) => Prisma.sql`(${randomUUID()}, ${r.when}, ${r.value}, now(), ${r.entityId}, ${r.signalId}, ${source.id})`,
        ),
      );
      await this.prisma.$executeRaw`
        INSERT INTO "${Prisma.raw(table)}" (id, "${Prisma.raw(timeColumn)}", value, "importedAt", "entityId", "signalId", "sourceId")
        VALUES ${valuesSql}
        ON CONFLICT ("entityId", "signalId", "${Prisma.raw(timeColumn)}")
        DO UPDATE SET value = EXCLUDED.value, "sourceId" = EXCLUDED."sourceId", "importedAt" = EXCLUDED."importedAt"
      `;
    }

    const scopeLabel =
      minWhen && maxWhen
        ? ` (covering ${minWhen.toISOString().slice(0, 10)} to ${maxWhen.toISOString().slice(0, 10)})`
        : '';
    // Only worth mentioning once it's a meaningful fraction of the source —
    // a handful of blank rows in an otherwise-clean sheet isn't news.
    const skipLabel =
      skippedRows > 0 && skippedRows >= rows.length * 0.1
        ? ` — ${skippedRows} row${skippedRows === 1 ? '' : 's'} skipped (no matching entity or valid date/time)`
        : '';
    return {
      imported: mergedRows.length,
      entities: entityNames.length,
      skipped: skippedRows,
      message: `Imported ${mergedRows.length} values across ${entityNames.length} entities${scopeLabel}${skipLabel}`,
    };
  }

  // Static facts have no time dimension: one current value per entity+signal,
  // stored as text since it may be numeric ("2.50") or not ("Beverages").
  private async ingestStaticRows(
    source: { id: string; entityColumn: string; signalColumns: Prisma.JsonValue },
    rows: Record<string, unknown>[],
    entityMap: Map<string, string>,
    signalMap: Map<string, string>,
    entityCount: number,
    onWriting?: () => Promise<void>,
  ) {
    const signalColumns = source.signalColumns as unknown as SignalColumnDto[];
    // StaticValue is unique on (entityId, signalId) — no date to disambiguate repeats
    // the way DailyValue/HighFrequencyValue have. A sheet/query can easily list the
    // same entity more than once, so dedupe here (last row wins) before inserting,
    // otherwise the upsert below fails outright on the very first duplicate pair.
    const staticRowsByKey = new Map<string, { entityId: string; signalId: string; value: string }>();
    for (const row of rows) {
      const entityId = entityMap.get(String(row[source.entityColumn]));
      if (!entityId) continue;
      for (const sc of signalColumns) {
        const raw = row[sc.column];
        if (raw === null || raw === undefined) continue;
        const signalId = signalMap.get(sc.signal)!;
        staticRowsByKey.set(`${entityId}:${signalId}`, { entityId, signalId, value: String(raw) });
      }
    }
    const staticRows = Array.from(staticRowsByKey.values());

    await onWriting?.();
    // Same true per-key upsert as daily/high-frequency values (see the
    // comment above that INSERT ... ON CONFLICT) — overwrite exactly the
    // entity+signal pairs this run re-supplies, and never anything else. An
    // entity/signal this run's rows happen to omit keeps whatever static
    // value it already had; nothing is ever deleted wholesale.
    const batches = chunk(staticRows, INSERT_BATCH_SIZE);
    for (const batch of batches) {
      if (batch.length === 0) continue;
      const valuesSql = Prisma.join(
        batch.map((r) => Prisma.sql`(${randomUUID()}, ${r.value}, now(), ${r.entityId}, ${r.signalId}, ${source.id})`),
      );
      await this.prisma.$executeRaw`
        INSERT INTO "StaticValue" (id, value, "importedAt", "entityId", "signalId", "sourceId")
        VALUES ${valuesSql}
        ON CONFLICT ("entityId", "signalId")
        DO UPDATE SET value = EXCLUDED.value, "sourceId" = EXCLUDED."sourceId", "importedAt" = EXCLUDED."importedAt"
      `;
    }

    return {
      imported: staticRows.length,
      entities: entityCount,
      message: `Imported ${staticRows.length} static values across ${entityCount} entities`,
    };
  }

  // Optional: when a source has a hierarchy mapping configured, resolve each
  // row's parent-entity value into an entity (creating it if new, same as any
  // other entity) and link the row's own entity under it in that hierarchy.
  // No cycle-checking here (unlike the interactive "assign parent" UI) — a
  // bulk import is assumed to represent a legitimate tree; a malformed sheet
  // producing a cycle is a rare edge case not worth guarding in the hot path.
  private async applyHierarchyMapping(
    workspaceId: string,
    source: {
      entityColumn: string;
      parentEntityColumn: string | null;
      parentEntityType: string | null;
      hierarchyId: string | null;
    },
    rows: Record<string, unknown>[],
    entityMap: Map<string, string>,
  ) {
    if (!source.parentEntityColumn || !source.parentEntityType || !source.hierarchyId) return;

    const childToParentName = new Map<string, string>();
    for (const row of rows) {
      const childName = String(row[source.entityColumn]);
      if (!childName || childName === 'null' || !entityMap.has(childName)) continue;
      const parentRaw = row[source.parentEntityColumn];
      if (parentRaw === null || parentRaw === undefined || parentRaw === '') continue;
      childToParentName.set(childName, String(parentRaw));
    }
    if (childToParentName.size === 0) return;

    const parentNames = Array.from(new Set(childToParentName.values()));
    const parentMap = await this.resolveEntityIds(workspaceId, source.parentEntityType, parentNames);

    // A parent entity needs a node of its own too, or it's an invisible
    // orphan — referenced as somebody's parentEntityId but with no row to
    // render in the tree, silently hiding every child underneath it. Default
    // new parents to root; `update: {}` is a no-op for one that already has
    // a node (e.g. a user nested it under something else by hand), so a
    // re-run never stomps on a manual placement.
    const parentIds = Array.from(new Set(parentMap.values()));
    await Promise.all(
      parentIds.map((parentId) =>
        this.prisma.hierarchyNode.upsert({
          where: { hierarchyId_entityId: { hierarchyId: source.hierarchyId!, entityId: parentId } },
          create: { hierarchyId: source.hierarchyId!, entityId: parentId, parentEntityId: null },
          update: {},
        }),
      ),
    );

    for (const [childName, parentName] of childToParentName) {
      const childId = entityMap.get(childName);
      const parentId = parentMap.get(parentName);
      if (!childId || !parentId || childId === parentId) continue;
      await this.prisma.hierarchyNode.upsert({
        where: { hierarchyId_entityId: { hierarchyId: source.hierarchyId, entityId: childId } },
        create: { hierarchyId: source.hierarchyId, entityId: childId, parentEntityId: parentId },
        update: { parentEntityId: parentId },
      });
    }
  }

  private async resolveEntityIds(workspaceId: string, entityType: string, names: string[]) {
    const existing = await this.prisma.entity.findMany({
      where: { workspaceId, type: entityType, name: { in: names } },
    });
    const map = new Map(existing.map((e) => [e.name, e.id]));
    const missing = names.filter((n) => !map.has(n));
    if (missing.length > 0) {
      await this.prisma.entity.createMany({
        data: missing.map((name) => ({ workspaceId, type: entityType, name })),
        skipDuplicates: true,
      });
      const created = await this.prisma.entity.findMany({
        where: { workspaceId, type: entityType, name: { in: missing } },
      });
      for (const e of created) map.set(e.name, e.id);
    }
    return map;
  }

  private async resolveSignalIds(workspaceId: string, columns: SignalColumnDto[], aggregationLevel: string) {
    const names = columns.map((c) => c.signal);
    const existing = await this.prisma.signal.findMany({ where: { workspaceId, name: { in: names } } });
    const map = new Map(existing.map((s) => [s.name, s.id]));
    const missing = columns.filter((c) => !map.has(c.signal));
    if (missing.length > 0) {
      await this.prisma.signal.createMany({
        data: missing.map((c) => ({ workspaceId, name: c.signal, unit: c.unit ?? null, aggregationLevel })),
        skipDuplicates: true,
      });
      const created = await this.prisma.signal.findMany({
        where: { workspaceId, name: { in: missing.map((c) => c.signal) } },
      });
      for (const s of created) map.set(s.name, s.id);
    }
    return map;
  }
}
