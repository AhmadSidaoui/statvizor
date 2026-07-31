import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { CreateUnitDto } from './dto/create-unit.dto';
import { CreateUnitRateDto } from './dto/create-unit-rate.dto';

@Injectable()
export class UnitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workspacesService: WorkspacesService,
  ) {}

  async listUnits(userId: string, workspaceId: string) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    return this.prisma.unit.findMany({ where: { workspaceId }, orderBy: { code: 'asc' } });
  }

  async createUnit(userId: string, workspaceId: string, dto: CreateUnitDto) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    return this.prisma.unit.create({
      data: { workspaceId, code: dto.code, name: dto.name ?? null },
    });
  }

  async deleteUnit(userId: string, workspaceId: string, unitId: string) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    const unit = await this.prisma.unit.findUnique({ where: { id: unitId } });
    if (!unit || unit.workspaceId !== workspaceId) {
      throw new NotFoundException('Unit not found');
    }
    await this.prisma.unit.delete({ where: { id: unitId } });
    return { deleted: true };
  }

  private async findUnitByCode(workspaceId: string, code: string) {
    return this.prisma.unit.findUnique({ where: { workspaceId_code: { workspaceId, code } } });
  }

  async listRates(userId: string, workspaceId: string, fromCode?: string, toCode?: string) {
    await this.workspacesService.assertMembership(userId, workspaceId);

    let fromUnitId: string | undefined;
    if (fromCode) {
      const unit = await this.findUnitByCode(workspaceId, fromCode);
      if (!unit) return [];
      fromUnitId = unit.id;
    }
    let toUnitId: string | undefined;
    if (toCode) {
      const unit = await this.findUnitByCode(workspaceId, toCode);
      if (!unit) return [];
      toUnitId = unit.id;
    }

    return this.prisma.unitConversionRate.findMany({
      where: { workspaceId, ...(fromUnitId && { fromUnitId }), ...(toUnitId && { toUnitId }) },
      include: { fromUnit: true, toUnit: true },
      orderBy: { effectiveFrom: 'desc' },
    });
  }

  async createRate(userId: string, workspaceId: string, dto: CreateUnitRateDto) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    const [fromUnit, toUnit] = await Promise.all([
      this.findUnitByCode(workspaceId, dto.fromCode),
      this.findUnitByCode(workspaceId, dto.toCode),
    ]);
    if (!fromUnit || !toUnit) {
      throw new BadRequestException('Both units must be created first, on the Units page, before adding a conversion rate');
    }
    return this.prisma.unitConversionRate.create({
      data: {
        workspaceId,
        fromUnitId: fromUnit.id,
        toUnitId: toUnit.id,
        rate: dto.rate,
        effectiveFrom: new Date(dto.effectiveFrom),
      },
      include: { fromUnit: true, toUnit: true },
    });
  }

  async deleteRate(userId: string, workspaceId: string, rateId: string) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    const rate = await this.prisma.unitConversionRate.findUnique({ where: { id: rateId } });
    if (!rate || rate.workspaceId !== workspaceId) {
      throw new NotFoundException('Rate not found');
    }
    await this.prisma.unitConversionRate.delete({ where: { id: rateId } });
    return { deleted: true };
  }

  // The full dated rate history for fromCode->toCode, ascending by
  // effectiveFrom — fetched ONCE per pair so a caller converting many rows
  // (e.g. a chart's worth of daily values) does a single query instead of one
  // per row. Falls back to the reverse pair (inverted) if only that direction
  // was ever entered. Empty when no applicable rate exists in either direction.
  async getRateTimeline(workspaceId: string, fromCode: string, toCode: string) {
    if (fromCode === toCode) return [{ effectiveFrom: new Date(0), rate: 1 }];
    const [fromUnit, toUnit] = await Promise.all([
      this.findUnitByCode(workspaceId, fromCode),
      this.findUnitByCode(workspaceId, toCode),
    ]);
    if (!fromUnit || !toUnit) return [];

    const direct = await this.prisma.unitConversionRate.findMany({
      where: { workspaceId, fromUnitId: fromUnit.id, toUnitId: toUnit.id },
      orderBy: { effectiveFrom: 'asc' },
    });
    if (direct.length > 0) return direct.map((r) => ({ effectiveFrom: r.effectiveFrom, rate: r.rate }));

    const reverse = await this.prisma.unitConversionRate.findMany({
      where: { workspaceId, fromUnitId: toUnit.id, toUnitId: fromUnit.id },
      orderBy: { effectiveFrom: 'asc' },
    });
    return reverse.map((r) => ({ effectiveFrom: r.effectiveFrom, rate: 1 / r.rate }));
  }

  // Picks the applicable rate from a timeline (see getRateTimeline): the
  // latest entry effective at or before atDate, or the latest entry overall
  // when atDate is omitted (date-less static values). Null if the timeline is
  // empty, or atDate predates every entry — the caller should leave the value
  // unconverted rather than guessing.
  pickRate(timeline: { effectiveFrom: Date; rate: number }[], atDate?: Date): number | null {
    let result: number | null = null;
    for (const entry of timeline) {
      if (!atDate || entry.effectiveFrom.getTime() <= atDate.getTime()) result = entry.rate;
      else break;
    }
    return result;
  }

  // Convenience single-value lookup built on the two primitives above — for
  // call sites converting just one value rather than a whole batch of rows.
  async resolveRate(workspaceId: string, fromCode: string, toCode: string, atDate?: Date): Promise<number | null> {
    const timeline = await this.getRateTimeline(workspaceId, fromCode, toCode);
    return this.pickRate(timeline, atDate);
  }

  // Unit codes fromCode has any rate history toward, direct or reverse —
  // powers the conversion toggle in the UI without per-surface computation.
  // userId is optional: DataService already asserts membership itself before
  // calling this internally, so it's only re-checked for the direct HTTP route.
  async convertibleTargets(workspaceId: string, fromCode: string, userId?: string): Promise<string[]> {
    if (userId) await this.workspacesService.assertMembership(userId, workspaceId);
    const fromUnit = await this.findUnitByCode(workspaceId, fromCode);
    if (!fromUnit) return [];

    const [asFrom, asTo] = await Promise.all([
      this.prisma.unitConversionRate.findMany({
        where: { workspaceId, fromUnitId: fromUnit.id },
        select: { toUnit: { select: { code: true } } },
        distinct: ['toUnitId'],
      }),
      this.prisma.unitConversionRate.findMany({
        where: { workspaceId, toUnitId: fromUnit.id },
        select: { fromUnit: { select: { code: true } } },
        distinct: ['fromUnitId'],
      }),
    ]);

    const codes = new Set<string>();
    for (const r of asFrom) codes.add(r.toUnit.code);
    for (const r of asTo) codes.add(r.fromUnit.code);
    return Array.from(codes);
  }
}
