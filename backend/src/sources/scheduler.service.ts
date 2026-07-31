import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { SourcesService } from './sources.service';
import { computeNextRun, ScheduleFrequency } from './schedule.util';

// Runs cron-triggered sources — there's no HTTP request/user behind this, so
// each due source borrows its workspace owner's userId to satisfy the same
// membership checks every other code path already goes through, rather than
// adding a parallel "trusted system caller" bypass.
@Injectable()
export class SchedulerService {
  private readonly logger = new Logger(SchedulerService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sourcesService: SourcesService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async handleScheduledRuns() {
    const now = new Date();
    const due = await this.prisma.dataSource.findMany({
      where: {
        scheduleFrequency: { not: null },
        nextRunAt: { lte: now },
        lastRunStatus: { not: 'running' },
      },
    });

    for (const source of due) {
      // Advance nextRunAt before dispatching, regardless of outcome below —
      // otherwise a source that fails to start (or whose owner is missing)
      // would be picked up again on every subsequent tick instead of waiting
      // for its next real slot.
      const next = computeNextRun(
        source.scheduleFrequency as ScheduleFrequency,
        source.scheduleHour ?? 0,
        source.scheduleDayOfWeek,
        source.scheduleDayOfMonth,
        now,
      );
      await this.prisma.dataSource.update({ where: { id: source.id }, data: { nextRunAt: next } });

      const owner = await this.prisma.workspaceMember.findFirst({
        where: { workspaceId: source.workspaceId, role: 'owner' },
        orderBy: { createdAt: 'asc' },
      });
      if (!owner) {
        this.logger.warn(`Skipping scheduled run for source ${source.id}: workspace has no owner`);
        continue;
      }

      try {
        await this.sourcesService.run(owner.userId, source.workspaceId, source.id, 'incremental');
      } catch (err) {
        this.logger.warn(
          `Scheduled run failed to start for source ${source.id}: ${err instanceof Error ? err.message : err}`,
        );
      }
    }
  }
}
