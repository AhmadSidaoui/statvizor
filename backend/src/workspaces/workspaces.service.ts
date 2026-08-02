import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

// The frontend cropper always renders a fixed small output, but this is a
// defensive server-side cap regardless of what actually sends the request —
// ~1.5MB of raw image data, comfortably more than a cropped icon needs.
const MAX_LOGO_DATA_URL_LENGTH = 2_000_000;

@Injectable()
export class WorkspacesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, name: string) {
    const workspace = await this.prisma.workspace.create({ data: { name } });
    await this.prisma.workspaceMember.create({
      data: { userId, workspaceId: workspace.id, role: 'owner' },
    });
    return workspace;
  }

  async listForUser(userId: string) {
    const memberships = await this.prisma.workspaceMember.findMany({
      where: { userId },
      include: { workspace: true },
      orderBy: { createdAt: 'asc' },
    });
    return memberships.map((m) => ({ ...m.workspace, role: m.role }));
  }

  // Every other service that touches workspace-scoped data calls this first —
  // the single place that enforces "you can only see workspaces you belong to."
  async assertMembership(userId: string, workspaceId: string) {
    const membership = await this.prisma.workspaceMember.findUnique({
      where: { userId_workspaceId: { userId, workspaceId } },
    });
    if (!membership) {
      throw new ForbiddenException('You do not have access to this workspace');
    }
    return membership;
  }

  // Gate for admin-only actions (e.g. wiping a workspace's data) — membership
  // alone isn't enough, the caller must be the workspace's owner.
  async assertOwner(userId: string, workspaceId: string) {
    const membership = await this.assertMembership(userId, workspaceId);
    if (membership.role !== 'owner') {
      throw new ForbiddenException('Only the workspace owner can perform this action');
    }
    return membership;
  }

  // Deletes everything a workspace's sources have ingested (entities, signals,
  // and every value table cascading from them) but keeps connections, sources,
  // and uploaded files intact so the owner can just re-run them afterward.
  async wipeData(userId: string, workspaceId: string) {
    await this.assertOwner(userId, workspaceId);

    await this.prisma.$transaction([
      this.prisma.entity.deleteMany({ where: { workspaceId } }),
      this.prisma.signal.deleteMany({ where: { workspaceId } }),
      this.prisma.dataSource.updateMany({
        where: { workspaceId },
        data: { lastRunAt: null, lastRunStatus: null, lastRunMessage: null },
      }),
    ]);

    return { wiped: true };
  }

  // Owner-only, matching the Settings page's existing gate for workspace-level
  // changes. logoDataUrl === null clears it (reverts the sidebar to the
  // default mark); a real value must look like an image data URL and stay
  // under the size cap.
  async updateLogo(userId: string, workspaceId: string, logoDataUrl: string | null | undefined) {
    await this.assertOwner(userId, workspaceId);

    if (logoDataUrl) {
      if (!logoDataUrl.startsWith('data:image/')) {
        throw new BadRequestException('Logo must be an image');
      }
      if (logoDataUrl.length > MAX_LOGO_DATA_URL_LENGTH) {
        throw new BadRequestException('Logo image is too large');
      }
    }

    return this.prisma.workspace.update({
      where: { id: workspaceId },
      data: { logoDataUrl: logoDataUrl ?? null },
    });
  }

  // Any member can set this (not owner-only, unlike logo/wipe) — it's a
  // dashboard-configuration choice, not a destructive or administrative one.
  // signalId === null clears the override, reverting to DataService's
  // name-based auto-detect heuristic.
  async updateRevenueSignal(userId: string, workspaceId: string, signalId: string | null) {
    await this.assertMembership(userId, workspaceId);

    if (signalId) {
      const signal = await this.prisma.signal.findUnique({ where: { id: signalId } });
      if (!signal || signal.workspaceId !== workspaceId) {
        throw new BadRequestException('Signal not found in this workspace');
      }
      if (signal.aggregationLevel !== 'daily') {
        throw new BadRequestException('Only a daily signal can be used as the revenue signal');
      }
    }

    return this.prisma.workspace.update({
      where: { id: workspaceId },
      data: { revenueSignalId: signalId },
    });
  }

  // Shared validation for the signal-override setters below — signalId ===
  // null always clears the override, no validation needed for that case.
  private async validateSignalOverride(workspaceId: string, signalId: string | null, requiredLevel: string) {
    if (!signalId) return;
    const signal = await this.prisma.signal.findUnique({ where: { id: signalId } });
    if (!signal || signal.workspaceId !== workspaceId) {
      throw new BadRequestException('Signal not found in this workspace');
    }
    if (signal.aggregationLevel !== requiredLevel) {
      throw new BadRequestException(`Only a ${requiredLevel} signal can be used here`);
    }
  }

  // Same pattern as updateRevenueSignal, for the Dashboard's Costs tab.
  async updateCostSignal(userId: string, workspaceId: string, signalId: string | null) {
    await this.assertMembership(userId, workspaceId);
    await this.validateSignalOverride(workspaceId, signalId, 'daily');
    return this.prisma.workspace.update({ where: { id: workspaceId }, data: { costSignalId: signalId } });
  }

  // The three Inventory dashboard signal overrides below are all "static"
  // (current on-hand snapshot, not a time series).
  async updateStockUnitsSignal(userId: string, workspaceId: string, signalId: string | null) {
    await this.assertMembership(userId, workspaceId);
    await this.validateSignalOverride(workspaceId, signalId, 'static');
    return this.prisma.workspace.update({ where: { id: workspaceId }, data: { stockUnitsSignalId: signalId } });
  }

  async updateStockWeightSignal(userId: string, workspaceId: string, signalId: string | null) {
    await this.assertMembership(userId, workspaceId);
    await this.validateSignalOverride(workspaceId, signalId, 'static');
    return this.prisma.workspace.update({ where: { id: workspaceId }, data: { stockWeightSignalId: signalId } });
  }

  async updateReorderThresholdSignal(userId: string, workspaceId: string, signalId: string | null) {
    await this.assertMembership(userId, workspaceId);
    await this.validateSignalOverride(workspaceId, signalId, 'static');
    return this.prisma.workspace.update({ where: { id: workspaceId }, data: { reorderThresholdSignalId: signalId } });
  }

  // Cheap aggregate counts for the Dashboard page — computed via prisma.count()
  // rather than fetching full lists client-side (the Entities table alone can
  // already run into the hundreds of rows per workspace).
  async getStats(userId: string, workspaceId: string) {
    await this.assertMembership(userId, workspaceId);

    const [entityCount, signalCount, connectionCount, sourceCount, dailyCount, highFrequencyCount, staticCount] =
      await Promise.all([
        this.prisma.entity.count({ where: { workspaceId } }),
        this.prisma.signal.count({ where: { workspaceId } }),
        this.prisma.databaseConnection.count({ where: { workspaceId } }),
        this.prisma.dataSource.count({ where: { workspaceId } }),
        this.prisma.dailyValue.count({ where: { entity: { workspaceId } } }),
        this.prisma.highFrequencyValue.count({ where: { entity: { workspaceId } } }),
        this.prisma.staticValue.count({ where: { entity: { workspaceId } } }),
      ]);

    return {
      entityCount,
      signalCount,
      connectionCount,
      sourceCount,
      totalValues: dailyCount + highFrequencyCount + staticCount,
    };
  }
}
