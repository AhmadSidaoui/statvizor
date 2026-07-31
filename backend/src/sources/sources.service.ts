import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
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
const INCREMENTAL_BUFFER_MS = 2 * 24 * 60 * 60 * 1000;

type RunMode = 'full' | 'incremental';
type RunStage = 'connecting' | 'fetching' | 'mapping' | 'writing';

@Injectable()
export class SourcesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workspacesService: WorkspacesService,
    private readonly connectionsService: ConnectionsService,
    private readonly filesService: FilesService,
  ) {}

  async create(userId: string, workspaceId: string, dto: CreateSourceDto) {
    await this.workspacesService.assertMembership(userId, workspaceId);

    if (dto.type === 'sql') {
      if (!dto.connectionId || !dto.query) {
        throw new BadRequestException('SQL sources require connectionId and query');
      }
      // Confirms the connection exists and belongs to this same workspace.
      await this.connectionsService.findOwned(userId, workspaceId, dto.connectionId);

      return this.prisma.dataSource.create({
        data: {
          workspaceId,
          type: 'sql',
          connectionId: dto.connectionId,
          query: dto.query,
          name: dto.name,
          entityColumn: dto.entityColumn,
          entityType: dto.entityType,
          timestampColumn: dto.timestampColumn,
          aggregationLevel: dto.aggregationLevel,
          signalColumns: dto.signalColumns as unknown as Prisma.InputJsonValue,
        },
      });
    }

    if (!dto.fileId || !dto.sheetName) {
      throw new BadRequestException('File sources require fileId and sheetName');
    }
    // Confirms the file exists and belongs to this same workspace.
    await this.filesService.getOwnedFile(userId, workspaceId, dto.fileId);

    return this.prisma.dataSource.create({
      data: {
        workspaceId,
        type: 'file',
        fileId: dto.fileId,
        sheetName: dto.sheetName,
        name: dto.name,
        entityColumn: dto.entityColumn,
        entityType: dto.entityType,
        timestampColumn: dto.timestampColumn,
        aggregationLevel: dto.aggregationLevel,
        signalColumns: dto.signalColumns as unknown as Prisma.InputJsonValue,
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
        ...(dto.fileId !== undefined && { fileId: dto.fileId }),
        ...(dto.sheetName !== undefined && { sheetName: dto.sheetName }),
        ...(dto.entityColumn !== undefined && { entityColumn: dto.entityColumn }),
        ...(dto.entityType !== undefined && { entityType: dto.entityType }),
        ...(dto.timestampColumn !== undefined && { timestampColumn: dto.timestampColumn }),
        ...(dto.aggregationLevel !== undefined && { aggregationLevel: dto.aggregationLevel }),
        ...(dto.signalColumns !== undefined && {
          signalColumns: dto.signalColumns as unknown as Prisma.InputJsonValue,
        }),
      },
    });
  }

  async remove(userId: string, workspaceId: string, sourceId: string) {
    await this.findOwnedSource(userId, workspaceId, sourceId);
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

  async run(userId: string, workspaceId: string, sourceId: string, mode: RunMode = 'full') {
    const source = await this.findOwnedSource(userId, workspaceId, sourceId);

    if (source.lastRunStatus === 'running') {
      const startedAt = source.runStartedAt?.getTime() ?? 0;
      if (Date.now() - startedAt < STALE_RUN_MS) {
        throw new BadRequestException('A run is already in progress for this source');
      }
    }

    const effectiveMode: RunMode = source.aggregationLevel === 'static' ? 'full' : mode;

    await this.prisma.dataSource.update({
      where: { id: source.id },
      data: {
        lastRunStatus: 'running',
        runStage: 'connecting',
        runStartedAt: new Date(),
        lastRunMessage: null,
      },
    });

    this.executeRun(userId, workspaceId, source, effectiveMode).catch(() => undefined);

    return { started: true as const };
  }

  private async executeRun(
    userId: string,
    workspaceId: string,
    source: Awaited<ReturnType<SourcesService['findOwnedSource']>>,
    mode: RunMode,
  ) {
    try {
      let rows: Record<string, unknown>[];
      if (source.type === 'sql') {
        rows = await this.fetchSqlRows(userId, workspaceId, source, () => this.setStage(source.id, 'fetching'));
      } else {
        await this.setStage(source.id, 'fetching');
        rows = await this.fetchFileRows(userId, workspaceId, source);
      }

      await this.setStage(source.id, 'mapping');
      const since =
        mode === 'incremental' && source.lastRunAt
          ? new Date(source.lastRunAt.getTime() - INCREMENTAL_BUFFER_MS)
          : null;
      const firstRunFallback = mode === 'incremental' && !source.lastRunAt;

      const result = await this.ingestRows(workspaceId, source, rows, since, () => this.setStage(source.id, 'writing'));

      await this.prisma.dataSource.update({
        where: { id: source.id },
        data: {
          lastRunAt: new Date(),
          lastRunStatus: 'success',
          lastRunMessage: firstRunFallback ? `First run — imported full history. ${result.message}` : result.message,
          lastRunMode: mode,
          runStage: null,
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      // Deliberately leave runStage as whatever it was when the error hit —
      // the Workflows pipeline graph uses it to show which stage failed.
      // It's overwritten fresh the next time this source runs (run() always
      // sets it back to 'connecting' at the start), so nothing goes stale.
      await this.prisma.dataSource.update({
        where: { id: source.id },
        data: { lastRunAt: new Date(), lastRunStatus: 'failed', lastRunMessage: message, lastRunMode: mode },
      });
    }
  }

  private async fetchSqlRows(
    userId: string,
    workspaceId: string,
    source: { connectionId: string | null; query: string | null },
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
      const result = await pool.request().query<Record<string, unknown>>(source.query);
      return result.recordset;
    } finally {
      await pool.close().catch(() => undefined);
    }
  }

  private async fetchFileRows(
    userId: string,
    workspaceId: string,
    source: { fileId: string | null; sheetName: string | null },
  ): Promise<Record<string, unknown>[]> {
    if (!source.fileId || !source.sheetName) {
      throw new BadRequestException('This source is missing its file or sheet');
    }
    const file = await this.filesService.getOwnedFile(userId, workspaceId, source.fileId);
    return this.filesService.parseSheetRows(Buffer.from(file.data), source.sheetName);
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
    },
    rows: Record<string, unknown>[],
    since: Date | null,
    onWriting?: () => Promise<void>,
  ) {
    const signalColumns = source.signalColumns as unknown as SignalColumnDto[];

    if (source.aggregationLevel === 'static') {
      const entityNames = Array.from(
        new Set(rows.map((r) => String(r[source.entityColumn])).filter((n) => n && n !== 'null')),
      );
      const entityMap = await this.resolveEntityIds(workspaceId, source.entityType, entityNames);
      const signalMap = await this.resolveSignalIds(workspaceId, signalColumns, source.aggregationLevel);
      return this.ingestStaticRows(source, rows, entityMap, signalMap, entityNames.length, onWriting);
    }

    const isDaily = source.aggregationLevel === 'daily';
    // DailyValue.date is a @db.Date column with no time-of-day — Postgres compares
    // it against `since` by casting `since` down to a plain date first, which floors
    // away its time component. If this in-JS filter didn't floor the same way, the
    // two sides would disagree on `since`'s day and deleteMany could wipe a day of
    // rows this filter excluded from re-insertion, permanently losing that day.
    const sinceCutoff =
      since && isDaily ? new Date(Date.UTC(since.getUTCFullYear(), since.getUTCMonth(), since.getUTCDate())) : since;
    const rawValueRows: { entityName: string; entityId?: string; signal: SignalColumnDto; when: Date; value: number }[] =
      [];
    for (const row of rows) {
      const entityName = String(row[source.entityColumn]);
      // Non-static sources are validated (create/update DTOs) to always have a timestampColumn.
      const rawTimestamp = row[source.timestampColumn!];
      const when = rawTimestamp instanceof Date ? rawTimestamp : new Date(rawTimestamp as string | number);
      if (!entityName || entityName === 'null' || Number.isNaN(when.getTime())) continue;
      if (sinceCutoff && when < sinceCutoff) continue;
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

    const valueRows: { entityId: string; signalId: string; when: Date; value: number }[] = [];
    for (const r of rawValueRows) {
      const entityId = entityMap.get(r.entityName);
      if (!entityId) continue;
      valueRows.push({ entityId, signalId: signalMap.get(r.signal.signal)!, when: r.when, value: r.value });
    }

    // Two source rows can legitimately map to the same entity+signal+timestamp
    // (e.g. a query grouped by an extra dimension we don't model, like currency,
    // producing separate rows for the same item/date) — collapse them by
    // summing, matching the SUM() aggregation the source query itself already
    // performs, instead of letting DailyValue/HighFrequencyValue's unique
    // index reject the second row and fail the whole run.
    const merged = new Map<string, { entityId: string; signalId: string; when: Date; value: number }>();
    for (const r of valueRows) {
      const key = `${r.entityId}:${r.signalId}:${r.when.getTime()}`;
      const existing = merged.get(key);
      if (existing) existing.value += r.value;
      else merged.set(key, { ...r });
    }
    const mergedRows = Array.from(merged.values());

    await onWriting?.();
    const batches = chunk(mergedRows, INSERT_BATCH_SIZE);
    if (isDaily) {
      await this.prisma.$transaction([
        this.prisma.dailyValue.deleteMany({
          where: { sourceId: source.id, ...(sinceCutoff && { date: { gte: sinceCutoff } }) },
        }),
        ...batches.map((batch) =>
          this.prisma.dailyValue.createMany({
            data: batch.map((r) => ({
              entityId: r.entityId,
              signalId: r.signalId,
              date: r.when,
              value: r.value,
              sourceId: source.id,
            })),
          }),
        ),
      ]);
    } else {
      await this.prisma.$transaction([
        this.prisma.highFrequencyValue.deleteMany({
          where: { sourceId: source.id, ...(since && { timestamp: { gte: since } }) },
        }),
        ...batches.map((batch) =>
          this.prisma.highFrequencyValue.createMany({
            data: batch.map((r) => ({
              entityId: r.entityId,
              signalId: r.signalId,
              timestamp: r.when,
              value: r.value,
              sourceId: source.id,
            })),
          }),
        ),
      ]);
    }

    const scopeLabel = since ? ` (incremental since ${since.toISOString().slice(0, 10)})` : '';
    return {
      imported: mergedRows.length,
      entities: entityNames.length,
      message: `Imported ${mergedRows.length} values across ${entityNames.length} entities${scopeLabel}`,
    };
  }

  // Static facts have no time dimension: one current value per entity+signal,
  // replaced wholesale on each run (same delete-and-reinsert pattern as
  // daily/high_frequency), and the value is stored as text since it may be
  // numeric ("2.50") or not ("Beverages").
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
    // otherwise createMany fails outright on the very first duplicate pair.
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
    const batches = chunk(staticRows, INSERT_BATCH_SIZE);
    await this.prisma.$transaction([
      this.prisma.staticValue.deleteMany({ where: { sourceId: source.id } }),
      ...batches.map((batch) =>
        this.prisma.staticValue.createMany({
          data: batch.map((r) => ({
            entityId: r.entityId,
            signalId: r.signalId,
            value: r.value,
            sourceId: source.id,
          })),
        }),
      ),
    ]);

    return {
      imported: staticRows.length,
      entities: entityCount,
      message: `Imported ${staticRows.length} static values across ${entityCount} entities`,
    };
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
