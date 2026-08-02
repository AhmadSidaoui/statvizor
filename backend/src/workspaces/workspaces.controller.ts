import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AdminGuard } from '../admin/admin.guard';
import { CurrentUser, AuthenticatedUser } from '../auth/current-user.decorator';
import { WorkspacesService } from './workspaces.service';
import { CreateWorkspaceDto } from './dto/create-workspace.dto';
import { UpdateWorkspaceLogoDto } from './dto/update-workspace-logo.dto';
import { UpdateRevenueSignalDto } from './dto/update-revenue-signal.dto';
import { UpdateCostSignalDto } from './dto/update-cost-signal.dto';
import { UpdateStockUnitsSignalDto } from './dto/update-stock-units-signal.dto';
import { UpdateStockWeightSignalDto } from './dto/update-stock-weight-signal.dto';
import { UpdateReorderThresholdSignalDto } from './dto/update-reorder-threshold-signal.dto';

@UseGuards(JwtAuthGuard)
@Controller('workspaces')
export class WorkspacesController {
  constructor(private readonly workspacesService: WorkspacesService) {}

  // Admin-only — non-admins only ever get access to a workspace via an
  // admin's explicit grant (see AdminController), never by creating their own.
  @UseGuards(AdminGuard)
  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateWorkspaceDto) {
    return this.workspacesService.create(user.userId, dto.name);
  }

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.workspacesService.listForUser(user.userId);
  }

  @Post(':workspaceId/wipe-data')
  wipeData(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.workspacesService.wipeData(user.userId, workspaceId);
  }

  @Get(':workspaceId/stats')
  getStats(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.workspacesService.getStats(user.userId, workspaceId);
  }

  @Patch(':workspaceId/logo')
  updateLogo(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Body() dto: UpdateWorkspaceLogoDto,
  ) {
    return this.workspacesService.updateLogo(user.userId, workspaceId, dto.logoDataUrl);
  }

  @Patch(':workspaceId/revenue-signal')
  updateRevenueSignal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Body() dto: UpdateRevenueSignalDto,
  ) {
    return this.workspacesService.updateRevenueSignal(user.userId, workspaceId, dto.signalId ?? null);
  }

  @Patch(':workspaceId/cost-signal')
  updateCostSignal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Body() dto: UpdateCostSignalDto,
  ) {
    return this.workspacesService.updateCostSignal(user.userId, workspaceId, dto.signalId ?? null);
  }

  @Patch(':workspaceId/stock-units-signal')
  updateStockUnitsSignal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Body() dto: UpdateStockUnitsSignalDto,
  ) {
    return this.workspacesService.updateStockUnitsSignal(user.userId, workspaceId, dto.signalId ?? null);
  }

  @Patch(':workspaceId/stock-weight-signal')
  updateStockWeightSignal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Body() dto: UpdateStockWeightSignalDto,
  ) {
    return this.workspacesService.updateStockWeightSignal(user.userId, workspaceId, dto.signalId ?? null);
  }

  @Patch(':workspaceId/reorder-threshold-signal')
  updateReorderThresholdSignal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Body() dto: UpdateReorderThresholdSignalDto,
  ) {
    return this.workspacesService.updateReorderThresholdSignal(user.userId, workspaceId, dto.signalId ?? null);
  }
}
