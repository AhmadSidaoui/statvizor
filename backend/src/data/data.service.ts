import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { UnitsService } from '../units/units.service';
import { HierarchiesService } from '../hierarchies/hierarchies.service';
import { CreateSignalDto } from './dto/create-signal.dto';
import { UpdateSignalDto } from './dto/update-signal.dto';
import { CreateEntityDto } from './dto/create-entity.dto';
import { UpsertManualValueDto } from './dto/upsert-manual-value.dto';

const VALUE_COUNTS_INCLUDE = {
  _count: { select: { dailyValues: true, highFrequencyValues: true, staticValues: true } },
} as const;

@Injectable()
export class DataService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workspacesService: WorkspacesService,
    private readonly unitsService: UnitsService,
    private readonly hierarchiesService: HierarchiesService,
  ) {}

  // Uses groupBy instead of a per-row `_count` include — Prisma turns a
  // multi-relation `_count` into 3 correlated subqueries PER ROW, which gets
  // slow fast as the signal/entity list grows. 3 grouped queries total (one
  // per value table), each scanning once, is far cheaper at any real scale.
  async listSignals(userId: string, workspaceId: string) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    const [signals, dailyCounts, hfCounts, staticCounts] = await Promise.all([
      this.prisma.signal.findMany({ where: { workspaceId }, orderBy: { name: 'asc' } }),
      this.prisma.dailyValue.groupBy({ by: ['signalId'], where: { signal: { workspaceId } }, _count: { _all: true } }),
      this.prisma.highFrequencyValue.groupBy({
        by: ['signalId'],
        where: { signal: { workspaceId } },
        _count: { _all: true },
      }),
      this.prisma.staticValue.groupBy({ by: ['signalId'], where: { signal: { workspaceId } }, _count: { _all: true } }),
    ]);
    const dailyMap = new Map(dailyCounts.map((c) => [c.signalId, c._count._all]));
    const hfMap = new Map(hfCounts.map((c) => [c.signalId, c._count._all]));
    const staticMap = new Map(staticCounts.map((c) => [c.signalId, c._count._all]));
    return signals.map((s) => ({
      ...s,
      _count: {
        dailyValues: dailyMap.get(s.id) ?? 0,
        highFrequencyValues: hfMap.get(s.id) ?? 0,
        staticValues: staticMap.get(s.id) ?? 0,
      },
    }));
  }

  async createSignal(userId: string, workspaceId: string, dto: CreateSignalDto) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    try {
      return await this.prisma.signal.create({
        data: { workspaceId, name: dto.name, unit: dto.unit ?? null, aggregationLevel: dto.aggregationLevel },
        include: VALUE_COUNTS_INCLUDE,
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new BadRequestException('A signal with this name already exists');
      }
      throw err;
    }
  }

  async updateSignal(userId: string, workspaceId: string, signalId: string, dto: UpdateSignalDto) {
    await this.getOwnedSignal(userId, workspaceId, signalId);
    return this.prisma.signal.update({
      where: { id: signalId },
      data: { unit: dto.unit },
      include: VALUE_COUNTS_INCLUDE,
    });
  }

  async deleteSignal(userId: string, workspaceId: string, signalId: string) {
    await this.getOwnedSignal(userId, workspaceId, signalId);
    await this.prisma.signal.delete({ where: { id: signalId } });
    return { deleted: true };
  }

  // cascadeChildren decides what happens to this entity's descendants across
  // every hierarchy it's a parent in (there may be several): true deletes
  // them too (and everything tied to them — their values cascade via each
  // value table's own FK), false/undefined just detaches them (each becomes
  // a root node in whichever hierarchy it was under this entity in — the
  // DB's onDelete: SetNull on parentEntityId handles that automatically once
  // this entity itself is deleted below). Callers that haven't checked for
  // descendants first (deleteEntity is also called with no options from
  // older/simpler flows) get the safe default: detach, never silently cascade.
  async deleteEntity(userId: string, workspaceId: string, entityId: string, cascadeChildren = false) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    const entity = await this.prisma.entity.findUnique({ where: { id: entityId } });
    if (!entity || entity.workspaceId !== workspaceId) {
      throw new NotFoundException('Entity not found');
    }

    let descendantsDeleted = 0;
    if (cascadeChildren) {
      const { uniqueEntityIds } = await this.hierarchiesService.getDescendantsAcrossHierarchies(
        userId,
        workspaceId,
        entityId,
      );
      if (uniqueEntityIds.length > 0) {
        const result = await this.prisma.entity.deleteMany({ where: { id: { in: uniqueEntityIds } } });
        descendantsDeleted = result.count;
      }
    }

    await this.prisma.entity.delete({ where: { id: entityId } });
    return { deleted: true, descendantsDeleted };
  }

  // Every distinct entity type in the workspace — used by Manual Entry's type
  // picker so it can offer existing types (Product, Store, ...) plus letting
  // the user type a brand new one, same free-text convention entities already use.
  async listEntityTypes(userId: string, workspaceId: string) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    const rows = await this.prisma.entity.findMany({
      where: { workspaceId },
      select: { type: true },
      distinct: ['type'],
      orderBy: { type: 'asc' },
    });
    return rows.map((r) => r.type);
  }

  // findOrCreate rather than a hard create — Manual Entry calls this whenever
  // a user types a product/store/etc name that might already exist (re-adding
  // to the grid after a refresh, a typo-fixed retype, ...), and re-hitting the
  // same name should never be an error the way it would be for a strict CRUD create.
  async createEntity(userId: string, workspaceId: string, dto: CreateEntityDto) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    const existing = await this.prisma.entity.findUnique({
      where: { workspaceId_type_name: { workspaceId, type: dto.type, name: dto.name } },
    });
    if (existing) return existing;
    return this.prisma.entity.create({ data: { workspaceId, type: dto.type, name: dto.name } });
  }

  // The Manual Entry grid's per-cell writes still need a DataSource row to
  // satisfy DailyValue/StaticValue's required sourceId FK — this is that
  // source, created lazily the first time someone types a value by hand.
  // Its own entityColumn/entityType/aggregationLevel/signalColumns are
  // meaningless placeholders (a manual entry can span any entity type or
  // signal), unlike a real sql/file source where those fields drive ingestion.
  private async getOrCreateManualSource(workspaceId: string) {
    const existing = await this.prisma.dataSource.findFirst({ where: { workspaceId, type: 'manual' } });
    if (existing) return existing;
    return this.prisma.dataSource.create({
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

  private async touchManualSource(sourceId: string, message: string) {
    await this.prisma.dataSource.update({
      where: { id: sourceId },
      data: { lastRunAt: new Date(), lastRunStatus: 'success', lastRunMode: 'full', lastRunMessage: message },
    });
  }

  // One cell of the Manual Entry grid. An empty/whitespace value clears that
  // cell (deletes the row) instead of failing validation — spreadsheets treat
  // "delete the contents" as a completely normal edit, not an error case.
  async upsertManualValue(userId: string, workspaceId: string, dto: UpsertManualValueDto) {
    await this.workspacesService.assertMembership(userId, workspaceId);

    const [entity, signal] = await Promise.all([
      this.prisma.entity.findUnique({ where: { id: dto.entityId } }),
      this.prisma.signal.findUnique({ where: { id: dto.signalId } }),
    ]);
    if (!entity || entity.workspaceId !== workspaceId) throw new NotFoundException('Entity not found');
    if (!signal || signal.workspaceId !== workspaceId) throw new NotFoundException('Signal not found');
    if (signal.aggregationLevel === 'high_frequency') {
      throw new BadRequestException('High-frequency signals cannot be edited manually yet');
    }

    const trimmed = dto.value.trim();
    const source = await this.getOrCreateManualSource(workspaceId);
    const touchMessage = `"${entity.name}" · ${signal.name} updated manually`;

    if (signal.aggregationLevel === 'static') {
      if (trimmed === '') {
        await this.prisma.staticValue.deleteMany({ where: { entityId: dto.entityId, signalId: dto.signalId } });
        await this.touchManualSource(source.id, touchMessage);
        return { cleared: true as const };
      }
      const row = await this.prisma.staticValue.upsert({
        where: { entityId_signalId: { entityId: dto.entityId, signalId: dto.signalId } },
        create: { entityId: dto.entityId, signalId: dto.signalId, value: trimmed, sourceId: source.id },
        update: { value: trimmed, sourceId: source.id },
      });
      await this.touchManualSource(source.id, touchMessage);
      return row;
    }

    // daily
    if (!dto.date) throw new BadRequestException('date is required for daily signals');
    const date = new Date(dto.date);
    if (Number.isNaN(date.getTime())) throw new BadRequestException('Invalid date');

    if (trimmed === '') {
      await this.prisma.dailyValue.deleteMany({ where: { entityId: dto.entityId, signalId: dto.signalId, date } });
      await this.touchManualSource(source.id, touchMessage);
      return { cleared: true as const };
    }
    const numeric = Number(trimmed);
    if (Number.isNaN(numeric)) throw new BadRequestException('Value must be a number');
    const row = await this.prisma.dailyValue.upsert({
      where: { entityId_signalId_date: { entityId: dto.entityId, signalId: dto.signalId, date } },
      create: { entityId: dto.entityId, signalId: dto.signalId, date, value: numeric, sourceId: source.id },
      update: { value: numeric, sourceId: source.id },
    });
    await this.touchManualSource(source.id, touchMessage);
    return row;
  }

  private async getOwnedSignal(userId: string, workspaceId: string, signalId: string) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    const signal = await this.prisma.signal.findUnique({ where: { id: signalId } });
    if (!signal || signal.workspaceId !== workspaceId) {
      throw new NotFoundException('Signal not found');
    }
    return signal;
  }

  async listEntities(
    userId: string,
    workspaceId: string,
    signalId?: string,
    options: { search?: string; limit?: number; type?: string } = {},
  ) {
    if (!signalId) {
      // No signal to rank by — the Entities management tab (and Manual Entry's
      // row list, scoped to one entity type) wants every matching entity in
      // the workspace, not a top-N-by-value picker list. Same groupBy approach
      // as listSignals — cheaper than a per-row `_count` include once the
      // entity list runs into the hundreds.
      await this.workspacesService.assertMembership(userId, workspaceId);
      const entities = await this.prisma.entity.findMany({
        where: {
          workspaceId,
          ...(options.type ? { type: options.type } : {}),
          ...(options.search ? { name: { contains: options.search, mode: 'insensitive' as const } } : {}),
        },
        orderBy: { name: 'asc' },
      });
      const entityIds = entities.map((e) => e.id);
      const [dailyCounts, hfCounts, staticCounts] = await Promise.all([
        this.prisma.dailyValue.groupBy({ by: ['entityId'], where: { entityId: { in: entityIds } }, _count: { _all: true } }),
        this.prisma.highFrequencyValue.groupBy({
          by: ['entityId'],
          where: { entityId: { in: entityIds } },
          _count: { _all: true },
        }),
        this.prisma.staticValue.groupBy({
          by: ['entityId'],
          where: { entityId: { in: entityIds } },
          _count: { _all: true },
        }),
      ]);
      const dailyMap = new Map(dailyCounts.map((c) => [c.entityId, c._count._all]));
      const hfMap = new Map(hfCounts.map((c) => [c.entityId, c._count._all]));
      const staticMap = new Map(staticCounts.map((c) => [c.entityId, c._count._all]));
      return entities.map((e) => ({
        id: e.id,
        name: e.name,
        type: e.type,
        createdAt: e.createdAt,
        valueCount: (dailyMap.get(e.id) ?? 0) + (hfMap.get(e.id) ?? 0) + (staticMap.get(e.id) ?? 0),
      }));
    }

    const signal = await this.getOwnedSignal(userId, workspaceId, signalId);
    const limit = options.limit ?? 10;

    let entityIdFilter: string[] | undefined;
    if (options.search) {
      const matches = await this.prisma.entity.findMany({
        where: { workspaceId, name: { contains: options.search, mode: 'insensitive' } },
        select: { id: true },
      });
      entityIdFilter = matches.map((m) => m.id);
      if (entityIdFilter.length === 0) return [];
    }

    const where = { signalId, ...(entityIdFilter ? { entityId: { in: entityIdFilter } } : {}) };
    const grouped =
      signal.aggregationLevel === 'daily'
        ? await this.prisma.dailyValue.groupBy({
            by: ['entityId'],
            where,
            _sum: { value: true },
            orderBy: { _sum: { value: 'desc' } },
            take: limit,
          })
        : await this.prisma.highFrequencyValue.groupBy({
            by: ['entityId'],
            where,
            _sum: { value: true },
            orderBy: { _sum: { value: 'desc' } },
            take: limit,
          });

    const entities = await this.prisma.entity.findMany({ where: { id: { in: grouped.map((g) => g.entityId) } } });
    const nameById = new Map(entities.map((e) => [e.id, e.name]));

    return grouped.map((g) => ({
      entityId: g.entityId,
      entityName: nameById.get(g.entityId) ?? g.entityId,
      total: g._sum.value ?? 0,
    }));
  }

  async listValues(
    userId: string,
    workspaceId: string,
    signalId: string,
    filters: { from?: string; to?: string; entityIds?: string[] },
    displayUnit?: string,
  ) {
    const signal = await this.getOwnedSignal(userId, workspaceId, signalId);

    const dateFilter =
      filters.from || filters.to
        ? {
            ...(filters.from ? { gte: new Date(filters.from) } : {}),
            ...(filters.to ? { lte: new Date(filters.to) } : {}),
          }
        : undefined;

    // filters.entityIds actually holds entity *names* (that's what the whole
    // frontend selects/displays by) — filtered through the entity relation
    // rather than a separate resolve-then-query round trip, since this DB is
    // a remote host where round trips (not query cost) dominate latency.
    const entityFilter =
      filters.entityIds && filters.entityIds.length > 0 ? { name: { in: filters.entityIds } } : undefined;

    const rows =
      signal.aggregationLevel === 'daily'
        ? await this.prisma.dailyValue.findMany({
            where: {
              signalId,
              ...(dateFilter ? { date: dateFilter } : {}),
              ...(entityFilter ? { entity: entityFilter } : {}),
            },
            orderBy: { date: 'asc' },
            include: { entity: true },
          })
        : await this.prisma.highFrequencyValue.findMany({
            where: {
              signalId,
              ...(dateFilter ? { timestamp: dateFilter } : {}),
              ...(entityFilter ? { entity: entityFilter } : {}),
            },
            orderBy: { timestamp: 'asc' },
            include: { entity: true },
          });

    const timeline =
      displayUnit && signal.unit && displayUnit !== signal.unit
        ? await this.unitsService.getRateTimeline(workspaceId, signal.unit, displayUnit)
        : null;

    return rows.map((r) => {
      const when = 'date' in r ? r.date : r.timestamp;
      const rate = timeline ? this.unitsService.pickRate(timeline, when) : null;
      return {
        entityId: r.entityId,
        entityName: r.entity.name,
        timestamp: when.toISOString(),
        value: rate !== null ? r.value * rate : r.value,
        unit: rate !== null ? displayUnit! : signal.unit,
      };
    });
  }

  // Pre-aggregated trend points for a sparkline — deliberately NOT the raw
  // per-entity-per-timestamp rows listValues() returns (for a signal tracked
  // across hundreds of entities, a 30-day window there is thousands of rows
  // to draw an 80px-wide preview). Daily signals sum server-side via groupBy
  // (at most `days` rows back); high-frequency signals take a bounded sample
  // of the most recent points instead of truncating sub-day timestamps.
  async getSignalTrend(userId: string, workspaceId: string, signalId: string, days = 30, displayUnit?: string) {
    const signal = await this.getOwnedSignal(userId, workspaceId, signalId);
    if (signal.aggregationLevel === 'static') return { values: [] };

    const to = new Date();
    const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);

    const timeline =
      displayUnit && signal.unit && displayUnit !== signal.unit
        ? await this.unitsService.getRateTimeline(workspaceId, signal.unit, displayUnit)
        : null;

    if (signal.aggregationLevel === 'daily') {
      const grouped = await this.prisma.dailyValue.groupBy({
        by: ['date'],
        where: { signalId, date: { gte: from, lte: to } },
        _sum: { value: true },
        orderBy: { date: 'asc' },
      });
      return {
        values: grouped.map((g) => {
          const value = g._sum.value ?? 0;
          const rate = timeline ? this.unitsService.pickRate(timeline, g.date) : null;
          return rate !== null ? value * rate : value;
        }),
      };
    }

    const rows = await this.prisma.highFrequencyValue.findMany({
      where: { signalId, timestamp: { gte: from, lte: to } },
      orderBy: { timestamp: 'desc' },
      select: { value: true, timestamp: true },
      take: 200,
    });
    return {
      values: rows
        .map((r) => {
          const rate = timeline ? this.unitsService.pickRate(timeline, r.timestamp) : null;
          return rate !== null ? r.value * rate : r.value;
        })
        .reverse(),
    };
  }

  // Which daily Signal the Dashboard's revenue figures are computed from —
  // an explicit per-workspace choice (Workspace.revenueSignalId, set via
  // WorkspacesService.updateRevenueSignal) wins when present; otherwise falls
  // back to the original heuristic (exact name match, else alphabetically
  // first daily signal), which stays in place for workspaces that never set
  // an explicit choice so nothing regresses for them.
  private async resolveRevenueSignal(workspaceId: string) {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
      select: { revenueSignalId: true },
    });
    if (workspace?.revenueSignalId) {
      const explicit = await this.prisma.signal.findUnique({ where: { id: workspace.revenueSignalId } });
      if (explicit) return explicit;
    }

    return (
      (await this.prisma.signal.findFirst({
        where: { workspaceId, name: 'sales_amount', aggregationLevel: 'daily' },
      })) ??
      (await this.prisma.signal.findFirst({
        where: { workspaceId, aggregationLevel: 'daily' },
        orderBy: { name: 'asc' },
      }))
    );
  }

  // Everything the Dashboard's financial view needs, in one call — this DB is
  // a remote host where round trips (not query cost) dominate latency, so this
  // batches every aggregate the page needs into one Promise.all rather than
  // making the frontend fire off several small requests. `from`/`to` is the
  // window the user picked on the dashboard (a year, a month, or a week
  // within a month) — the "previous period" comparison used for the delta
  // badges is always the immediately preceding window of the same length.
  async getFinancialSummary(userId: string, workspaceId: string, from: Date, to: Date, displayUnit?: string) {
    await this.workspacesService.assertMembership(userId, workspaceId);

    const revenueSignal = await this.resolveRevenueSignal(workspaceId);

    if (!revenueSignal) {
      return {
        available: false as const,
        currency: null,
        availableCurrencies: [] as string[],
        revenueSignalName: null,
        totalRevenue: 0,
        revenueChangePct: null,
        previousRevenue: null,
        totalUnits: null,
        unitsChangePct: null,
        previousUnits: null,
        avgPricePerUnit: null,
        activeProducts: 0,
        activeProductsList: [],
        salesByWeekday: [],
        topProducts: [],
      };
    }

    const unitsSignal = await this.prisma.signal.findFirst({ where: { workspaceId, name: 'units_sold' } });

    const currentFrom = from;
    const windowMs = to.getTime() - from.getTime();
    const previousFrom = new Date(currentFrom.getTime() - windowMs);
    const previousTo = currentFrom;

    const [dailyTrend, currentByEntity, previousByEntity, unitsByEntity, previousUnitsAgg] = await Promise.all([
      this.prisma.dailyValue.groupBy({
        by: ['date'],
        where: { signalId: revenueSignal.id, date: { gte: currentFrom, lte: to } },
        _sum: { value: true },
        orderBy: { date: 'asc' },
      }),
      this.prisma.dailyValue.groupBy({
        by: ['entityId'],
        where: { signalId: revenueSignal.id, date: { gte: currentFrom, lte: to } },
        _sum: { value: true },
        orderBy: { _sum: { value: 'desc' } },
      }),
      this.prisma.dailyValue.groupBy({
        by: ['entityId'],
        where: { signalId: revenueSignal.id, date: { gte: previousFrom, lt: previousTo } },
        _sum: { value: true },
      }),
      unitsSignal
        ? this.prisma.dailyValue.groupBy({
            by: ['entityId'],
            where: { signalId: unitsSignal.id, date: { gte: currentFrom, lte: to } },
            _sum: { value: true },
          })
        : Promise.resolve([]),
      unitsSignal
        ? this.prisma.dailyValue.aggregate({
            where: { signalId: unitsSignal.id, date: { gte: previousFrom, lt: previousTo } },
            _sum: { value: true },
          })
        : Promise.resolve(null),
    ]);

    // Conversion timeline for revenueSignal.unit -> displayUnit, fetched once.
    // Entity-level rollups are pre-summed by SQL across the whole window, so
    // they convert at the single latest rate — a deliberate simplification.
    const conversionTimeline =
      displayUnit && revenueSignal.unit && displayUnit !== revenueSignal.unit
        ? await this.unitsService.getRateTimeline(workspaceId, revenueSignal.unit, displayUnit)
        : null;
    const latestRate = conversionTimeline ? this.unitsService.pickRate(conversionTimeline) : null;
    const outputCurrency = latestRate !== null ? displayUnit! : revenueSignal.unit;
    const availableCurrencies = revenueSignal.unit
      ? Array.from(new Set([revenueSignal.unit, ...(await this.unitsService.convertibleTargets(workspaceId, revenueSignal.unit))]))
      : [];

    const totalRevenueRaw = currentByEntity.reduce((sum, r) => sum + (r._sum.value ?? 0), 0);
    const previousTotalRaw = previousByEntity.reduce((sum, r) => sum + (r._sum.value ?? 0), 0);
    const revenueChangePct = previousTotalRaw > 0 ? ((totalRevenueRaw - previousTotalRaw) / previousTotalRaw) * 100 : null;
    const totalRevenue = latestRate !== null ? totalRevenueRaw * latestRate : totalRevenueRaw;
    const previousRevenue = latestRate !== null ? previousTotalRaw * latestRate : previousTotalRaw;

    const currentByEntityMap = new Map(currentByEntity.map((r) => [r.entityId, r._sum.value ?? 0]));
    const unitsByEntityMap = new Map(unitsByEntity.map((r) => [r.entityId, r._sum.value ?? 0]));

    const totalUnits = unitsSignal ? Array.from(unitsByEntityMap.values()).reduce((a, b) => a + b, 0) : null;
    const avgPricePerUnit = totalUnits && totalUnits > 0 ? totalRevenue / totalUnits : null;
    const previousUnits = previousUnitsAgg?._sum.value ?? 0;
    const unitsChangePct =
      unitsSignal && previousUnits > 0 && totalUnits !== null ? ((totalUnits - previousUnits) / previousUnits) * 100 : null;

    const topEntityIds = currentByEntity.slice(0, 10).map((r) => r.entityId);

    // Every active entity needs a name for the "Active Products" popup list,
    // not just the top-10 subset used for the Top Products panel.
    const entities = await this.prisma.entity.findMany({
      where: { id: { in: currentByEntity.map((r) => r.entityId) } },
    });
    const nameById = new Map(entities.map((e) => [e.id, e.name]));

    const weekdaySums = [0, 0, 0, 0, 0, 0, 0];
    for (const d of dailyTrend) {
      const raw = d._sum.value ?? 0;
      const rate = conversionTimeline ? this.unitsService.pickRate(conversionTimeline, d.date) : null;
      weekdaySums[d.date.getDay()] += rate !== null ? raw * rate : raw;
    }

    return {
      available: true as const,
      currency: outputCurrency,
      availableCurrencies,
      revenueSignalName: revenueSignal.name,
      totalRevenue,
      revenueChangePct,
      previousRevenue,
      totalUnits,
      unitsChangePct,
      previousUnits: unitsSignal ? previousUnits : null,
      avgPricePerUnit,
      activeProducts: currentByEntity.length,
      // currentByEntity is already ordered by _sum.value desc (see the groupBy above).
      activeProductsList: currentByEntity.map((r) => {
        const revenue = r._sum.value ?? 0;
        return {
          entityId: r.entityId,
          entityName: nameById.get(r.entityId) ?? r.entityId,
          revenue: latestRate !== null ? revenue * latestRate : revenue,
          units: unitsSignal ? (unitsByEntityMap.get(r.entityId) ?? 0) : null,
        };
      }),
      salesByWeekday: weekdaySums.map((value, weekday) => ({ weekday, value })),
      topProducts: topEntityIds.map((id) => {
        const revenue = currentByEntityMap.get(id) ?? 0;
        return {
          entityId: id,
          entityName: nameById.get(id) ?? id,
          revenue: latestRate !== null ? revenue * latestRate : revenue,
          units: unitsSignal ? (unitsByEntityMap.get(id) ?? 0) : null,
        };
      }),
    };
  }

  // Full-history daily revenue, pre-summed server-side (one row per distinct
  // day, not per entity+day) — the Dashboard's week/month/year comparison
  // panel buckets this client-side, so it needs the whole timeline rather
  // than the last-N-days window getFinancialSummary works with.
  async getRevenueHistory(userId: string, workspaceId: string, displayUnit?: string) {
    await this.workspacesService.assertMembership(userId, workspaceId);

    const revenueSignal = await this.resolveRevenueSignal(workspaceId);

    if (!revenueSignal) {
      return { available: false as const, currency: null, history: [] };
    }

    const dailyTrend = await this.prisma.dailyValue.groupBy({
      by: ['date'],
      where: { signalId: revenueSignal.id },
      _sum: { value: true },
      orderBy: { date: 'asc' },
    });

    const conversionTimeline =
      displayUnit && revenueSignal.unit && displayUnit !== revenueSignal.unit
        ? await this.unitsService.getRateTimeline(workspaceId, revenueSignal.unit, displayUnit)
        : null;
    const latestRate = conversionTimeline ? this.unitsService.pickRate(conversionTimeline) : null;
    const outputCurrency = latestRate !== null ? displayUnit! : revenueSignal.unit;

    const history = dailyTrend.map((d) => {
      const raw = d._sum.value ?? 0;
      const rate = conversionTimeline ? this.unitsService.pickRate(conversionTimeline, d.date) : null;
      return { date: d.date.toISOString().slice(0, 10), value: rate !== null ? raw * rate : raw };
    });

    return { available: true as const, currency: outputCurrency, history };
  }

  // Static signals aren't tied to an entity type directly — the association is
  // implicit through which entities actually carry a StaticValue for them.
  async listStaticEntityTypes(userId: string, workspaceId: string) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    const rows = await this.prisma.entity.findMany({
      where: { workspaceId, staticValues: { some: {} } },
      select: { type: true },
      distinct: ['type'],
      orderBy: { type: 'asc' },
    });
    return rows.map((r) => r.type);
  }

  async getStaticData(userId: string, workspaceId: string, entityType: string, displayUnit?: string) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    const values = await this.prisma.staticValue.findMany({
      where: { entity: { workspaceId, type: entityType } },
      include: { entity: true, signal: true },
    });

    const columns = new Set<string>();
    const columnUnits: Record<string, string | null> = {};
    const rowsByEntityId = new Map<string, { entityId: string; entityName: string; values: Record<string, string> }>();
    for (const v of values) {
      columns.add(v.signal.name);
      columnUnits[v.signal.name] = v.signal.unit;
      if (!rowsByEntityId.has(v.entityId)) {
        rowsByEntityId.set(v.entityId, { entityId: v.entityId, entityName: v.entity.name, values: {} });
      }
      rowsByEntityId.get(v.entityId)!.values[v.signal.name] = v.value;
    }

    // Static facts have no date, so conversion uses the latest rate for each
    // convertible column rather than a per-row lookup. Only numeric-parseable
    // columns whose native unit differs from displayUnit are touched.
    if (displayUnit) {
      const columnRates = new Map<string, number>();
      for (const col of columns) {
        const unit = columnUnits[col];
        if (!unit || unit === displayUnit) continue;
        const timeline = await this.unitsService.getRateTimeline(workspaceId, unit, displayUnit);
        const rate = this.unitsService.pickRate(timeline);
        if (rate !== null) columnRates.set(col, rate);
      }
      for (const [col, rate] of columnRates) {
        columnUnits[col] = displayUnit;
        for (const row of rowsByEntityId.values()) {
          const raw = row.values[col];
          if (raw === undefined) continue;
          const num = Number(raw);
          if (Number.isNaN(num)) continue;
          row.values[col] = String(num * rate);
        }
      }
    }

    return {
      columns: Array.from(columns).sort(),
      columnUnits,
      rows: Array.from(rowsByEntityId.values()).sort((a, b) => a.entityName.localeCompare(b.entityName)),
    };
  }
}
