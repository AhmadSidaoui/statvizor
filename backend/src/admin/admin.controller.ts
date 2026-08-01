import { Body, Controller, Delete, Get, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AdminGuard } from './admin.guard';
import { CurrentUser, AuthenticatedUser } from '../auth/current-user.decorator';
import { AdminService } from './admin.service';
import { GrantWorkspaceDto } from './dto/grant-workspace.dto';

@UseGuards(JwtAuthGuard, AdminGuard)
@Controller('admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('users')
  listUsers() {
    return this.adminService.listUsers();
  }

  @Get('workspaces')
  listWorkspaces() {
    return this.adminService.listWorkspaces();
  }

  @Post('users/:id/approve')
  approve(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.adminService.approve(user.userId, id);
  }

  @Post('users/:id/reject')
  reject(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.adminService.reject(user.userId, id);
  }

  @Delete('users/:id')
  remove(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.adminService.remove(user.userId, id);
  }

  @Post('users/:id/workspaces')
  grantWorkspace(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: GrantWorkspaceDto,
  ) {
    return this.adminService.grantWorkspace(user.userId, id, dto.workspaceId);
  }

  @Delete('users/:id/workspaces/:workspaceId')
  revokeWorkspace(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('workspaceId') workspaceId: string,
  ) {
    return this.adminService.revokeWorkspace(user.userId, id, workspaceId);
  }
}
