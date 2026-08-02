import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { CreateHierarchyDto } from './dto/create-hierarchy.dto';
import { UpsertHierarchyNodeDto } from './dto/upsert-hierarchy-node.dto';

type NodeWithEntity = Prisma.HierarchyNodeGetPayload<{ include: { entity: true } }>;

@Injectable()
export class HierarchiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workspacesService: WorkspacesService,
  ) {}

  async listHierarchies(userId: string, workspaceId: string) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    const [hierarchies, counts] = await Promise.all([
      this.prisma.hierarchy.findMany({ where: { workspaceId }, orderBy: { name: 'asc' } }),
      this.prisma.hierarchyNode.groupBy({
        by: ['hierarchyId'],
        where: { hierarchy: { workspaceId } },
        _count: { _all: true },
      }),
    ]);
    const countMap = new Map(counts.map((c) => [c.hierarchyId, c._count._all]));
    return hierarchies.map((h) => ({ ...h, nodeCount: countMap.get(h.id) ?? 0 }));
  }

  async createHierarchy(userId: string, workspaceId: string, dto: CreateHierarchyDto) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    try {
      return await this.prisma.hierarchy.create({ data: { workspaceId, name: dto.name } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new BadRequestException('A hierarchy with this name already exists');
      }
      throw err;
    }
  }

  async deleteHierarchy(userId: string, workspaceId: string, hierarchyId: string) {
    await this.getOwnedHierarchy(userId, workspaceId, hierarchyId);
    // Only removes the hierarchy + its node links (cascade) — never touches
    // the entities themselves or the data recorded against them.
    await this.prisma.hierarchy.delete({ where: { id: hierarchyId } });
    return { deleted: true };
  }

  private async getOwnedHierarchy(userId: string, workspaceId: string, hierarchyId: string) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    const hierarchy = await this.prisma.hierarchy.findUnique({ where: { id: hierarchyId } });
    if (!hierarchy || hierarchy.workspaceId !== workspaceId) {
      throw new NotFoundException('Hierarchy not found');
    }
    return hierarchy;
  }

  async getTree(userId: string, workspaceId: string, hierarchyId: string) {
    await this.getOwnedHierarchy(userId, workspaceId, hierarchyId);
    const nodes = await this.prisma.hierarchyNode.findMany({
      where: { hierarchyId },
      include: { entity: true },
      orderBy: { entity: { name: 'asc' } },
    });
    // Flat list (id + parentId) — the frontend nests it into a tree client-side,
    // same convention as most tree UIs rather than shipping a pre-nested payload.
    return nodes.map((n) => ({
      entityId: n.entityId,
      name: n.entity.name,
      type: n.entity.type,
      parentEntityId: n.parentEntityId,
    }));
  }

  // BFS over one hierarchy's edges — small/medium node counts are the
  // expected scale here, so one findMany + in-memory traversal beats a
  // recursive CTE for how simple it keeps this.
  private async getDescendantsInHierarchy(hierarchyId: string, rootEntityId: string): Promise<NodeWithEntity[]> {
    const nodes = await this.prisma.hierarchyNode.findMany({ where: { hierarchyId }, include: { entity: true } });
    const childrenByParent = new Map<string, NodeWithEntity[]>();
    for (const n of nodes) {
      if (!n.parentEntityId) continue;
      if (!childrenByParent.has(n.parentEntityId)) childrenByParent.set(n.parentEntityId, []);
      childrenByParent.get(n.parentEntityId)!.push(n);
    }
    const result: NodeWithEntity[] = [];
    const visited = new Set<string>([rootEntityId]);
    const queue = [rootEntityId];
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const child of childrenByParent.get(current) ?? []) {
        if (visited.has(child.entityId)) continue;
        visited.add(child.entityId);
        result.push(child);
        queue.push(child.entityId);
      }
    }
    return result;
  }

  async upsertNode(userId: string, workspaceId: string, hierarchyId: string, dto: UpsertHierarchyNodeDto) {
    await this.getOwnedHierarchy(userId, workspaceId, hierarchyId);
    const entity = await this.prisma.entity.findUnique({ where: { id: dto.entityId } });
    if (!entity || entity.workspaceId !== workspaceId) throw new NotFoundException('Entity not found');

    const parentEntityId = dto.parentEntityId ?? null;
    if (parentEntityId) {
      if (parentEntityId === dto.entityId) throw new BadRequestException('An entity cannot be its own parent');
      const parent = await this.prisma.entity.findUnique({ where: { id: parentEntityId } });
      if (!parent || parent.workspaceId !== workspaceId) throw new NotFoundException('Parent entity not found');
      const descendants = await this.getDescendantsInHierarchy(hierarchyId, dto.entityId);
      if (descendants.some((d) => d.entityId === parentEntityId)) {
        throw new BadRequestException(
          'That would create a cycle — the chosen parent is currently a descendant of this entity in this hierarchy',
        );
      }
    }

    return this.prisma.hierarchyNode.upsert({
      where: { hierarchyId_entityId: { hierarchyId, entityId: dto.entityId } },
      create: { hierarchyId, entityId: dto.entityId, parentEntityId },
      update: { parentEntityId },
      include: { entity: true },
    });
  }

  // Same validation as upsertNode, but for many entities against one parent
  // in a single call — "add these specific entities" (multi-select) or "add
  // every entity of this type" (the frontend resolves the type into an id
  // list first). Builds the hierarchy's current edges once and does each
  // entity's cycle check in memory, rather than one findMany per entity.
  async bulkUpsertNodes(userId: string, workspaceId: string, hierarchyId: string, entityIds: string[], parentEntityId: string | null) {
    await this.getOwnedHierarchy(userId, workspaceId, hierarchyId);

    if (parentEntityId) {
      const parent = await this.prisma.entity.findUnique({ where: { id: parentEntityId } });
      if (!parent || parent.workspaceId !== workspaceId) throw new NotFoundException('Parent entity not found');
    }

    const uniqueIds = Array.from(new Set(entityIds));
    const entities = await this.prisma.entity.findMany({ where: { id: { in: uniqueIds }, workspaceId } });
    const entityById = new Map(entities.map((e) => [e.id, e]));

    const nodes = await this.prisma.hierarchyNode.findMany({ where: { hierarchyId } });
    const childrenByParent = new Map<string, string[]>();
    for (const n of nodes) {
      if (!n.parentEntityId) continue;
      if (!childrenByParent.has(n.parentEntityId)) childrenByParent.set(n.parentEntityId, []);
      childrenByParent.get(n.parentEntityId)!.push(n.entityId);
    }
    function isDescendant(rootId: string, targetId: string): boolean {
      const queue = [...(childrenByParent.get(rootId) ?? [])];
      const visited = new Set<string>();
      while (queue.length > 0) {
        const current = queue.shift()!;
        if (current === targetId) return true;
        if (visited.has(current)) continue;
        visited.add(current);
        queue.push(...(childrenByParent.get(current) ?? []));
      }
      return false;
    }

    let added = 0;
    const skipped: { entityId: string; reason: string }[] = [];
    for (const entityId of uniqueIds) {
      const entity = entityById.get(entityId);
      if (!entity) {
        skipped.push({ entityId, reason: 'Entity not found' });
        continue;
      }
      if (parentEntityId === entityId) {
        skipped.push({ entityId, reason: 'An entity cannot be its own parent' });
        continue;
      }
      if (parentEntityId && isDescendant(entityId, parentEntityId)) {
        skipped.push({ entityId, reason: 'Would create a cycle in this hierarchy' });
        continue;
      }
      await this.prisma.hierarchyNode.upsert({
        where: { hierarchyId_entityId: { hierarchyId, entityId } },
        create: { hierarchyId, entityId, parentEntityId },
        update: { parentEntityId },
      });
      added++;
    }

    return { added, skipped };
  }

  // Detach an entity from one hierarchy — its own children *in that
  // hierarchy* are promoted to its former parent (collapsing that level)
  // rather than being flattened all the way to root.
  async removeNode(userId: string, workspaceId: string, hierarchyId: string, entityId: string) {
    await this.getOwnedHierarchy(userId, workspaceId, hierarchyId);
    const node = await this.prisma.hierarchyNode.findUnique({
      where: { hierarchyId_entityId: { hierarchyId, entityId } },
    });
    if (!node) return { removed: true as const };

    await this.prisma.hierarchyNode.updateMany({
      where: { hierarchyId, parentEntityId: entityId },
      data: { parentEntityId: node.parentEntityId },
    });
    await this.prisma.hierarchyNode.delete({ where: { hierarchyId_entityId: { hierarchyId, entityId } } });
    return { removed: true as const };
  }

  // The entity itself plus every descendant, within one hierarchy — this is
  // what the Data page expands a rolled-up parent selection into.
  async getRollupMembers(userId: string, workspaceId: string, hierarchyId: string, entityId: string) {
    await this.getOwnedHierarchy(userId, workspaceId, hierarchyId);
    const rootEntity = await this.prisma.entity.findUnique({ where: { id: entityId } });
    if (!rootEntity || rootEntity.workspaceId !== workspaceId) throw new NotFoundException('Entity not found');
    const descendants = await this.getDescendantsInHierarchy(hierarchyId, entityId);
    return {
      entityId: rootEntity.id,
      name: rootEntity.name,
      members: [
        { id: rootEntity.id, name: rootEntity.name },
        ...descendants.map((d) => ({ id: d.entityId, name: d.entity.name })),
      ],
    };
  }

  // Every descendant of this entity across *every* hierarchy in the
  // workspace — used by the entity-delete confirmation to show what a
  // cascade would take with it, regardless of which hierarchy(ies) it spans.
  async getDescendantsAcrossHierarchies(userId: string, workspaceId: string, entityId: string) {
    await this.workspacesService.assertMembership(userId, workspaceId);
    const hierarchies = await this.prisma.hierarchy.findMany({ where: { workspaceId } });
    const descendants: { entityId: string; name: string; type: string; hierarchyId: string; hierarchyName: string }[] = [];
    const uniqueEntityIds = new Set<string>();
    for (const h of hierarchies) {
      const desc = await this.getDescendantsInHierarchy(h.id, entityId);
      for (const d of desc) {
        descendants.push({
          entityId: d.entityId,
          name: d.entity.name,
          type: d.entity.type,
          hierarchyId: h.id,
          hierarchyName: h.name,
        });
        uniqueEntityIds.add(d.entityId);
      }
    }
    return { descendants, uniqueEntityIds: Array.from(uniqueEntityIds) };
  }
}
