import { Body, Controller, Delete, Get, Param, Post, Put, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser, AuthenticatedUser } from '../auth/current-user.decorator';
import { HierarchiesService } from './hierarchies.service';
import { CreateHierarchyDto } from './dto/create-hierarchy.dto';
import { UpsertHierarchyNodeDto } from './dto/upsert-hierarchy-node.dto';
import { BulkUpsertHierarchyNodesDto } from './dto/bulk-upsert-hierarchy-nodes.dto';

@UseGuards(JwtAuthGuard)
@Controller('workspaces/:workspaceId/hierarchies')
export class HierarchiesController {
  constructor(private readonly hierarchiesService: HierarchiesService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.hierarchiesService.listHierarchies(user.userId, workspaceId);
  }

  @Post()
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Body() dto: CreateHierarchyDto,
  ) {
    return this.hierarchiesService.createHierarchy(user.userId, workspaceId, dto);
  }

  @Delete(':hierarchyId')
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Param('hierarchyId') hierarchyId: string,
  ) {
    return this.hierarchiesService.deleteHierarchy(user.userId, workspaceId, hierarchyId);
  }

  // Registered before ':hierarchyId/*' routes below so "descendants" isn't
  // swallowed as a :hierarchyId path segment.
  @Get('descendants/:entityId')
  descendantsAcrossHierarchies(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Param('entityId') entityId: string,
  ) {
    return this.hierarchiesService.getDescendantsAcrossHierarchies(user.userId, workspaceId, entityId);
  }

  @Get(':hierarchyId/tree')
  tree(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Param('hierarchyId') hierarchyId: string,
  ) {
    return this.hierarchiesService.getTree(user.userId, workspaceId, hierarchyId);
  }

  @Put(':hierarchyId/nodes')
  upsertNode(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Param('hierarchyId') hierarchyId: string,
    @Body() dto: UpsertHierarchyNodeDto,
  ) {
    return this.hierarchiesService.upsertNode(user.userId, workspaceId, hierarchyId, dto);
  }

  @Put(':hierarchyId/nodes/bulk')
  bulkUpsertNodes(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Param('hierarchyId') hierarchyId: string,
    @Body() dto: BulkUpsertHierarchyNodesDto,
  ) {
    return this.hierarchiesService.bulkUpsertNodes(user.userId, workspaceId, hierarchyId, dto.entityIds, dto.parentEntityId ?? null);
  }

  @Delete(':hierarchyId/nodes/:entityId')
  removeNode(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Param('hierarchyId') hierarchyId: string,
    @Param('entityId') entityId: string,
  ) {
    return this.hierarchiesService.removeNode(user.userId, workspaceId, hierarchyId, entityId);
  }

  @Get(':hierarchyId/rollup/:entityId')
  rollup(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Param('hierarchyId') hierarchyId: string,
    @Param('entityId') entityId: string,
  ) {
    return this.hierarchiesService.getRollupMembers(user.userId, workspaceId, hierarchyId, entityId);
  }
}
