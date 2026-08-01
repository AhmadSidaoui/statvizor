import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AdminGuard } from '../admin/admin.guard';
import { CurrentUser, AuthenticatedUser } from '../auth/current-user.decorator';
import { WorkspacesService } from './workspaces.service';
import { CreateWorkspaceDto } from './dto/create-workspace.dto';
import { UpdateWorkspaceLogoDto } from './dto/update-workspace-logo.dto';
import { UpdateRevenueSignalDto } from './dto/update-revenue-signal.dto';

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
}
