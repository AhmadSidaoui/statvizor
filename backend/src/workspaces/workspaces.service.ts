import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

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
