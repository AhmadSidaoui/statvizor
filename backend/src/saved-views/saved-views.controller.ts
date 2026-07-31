import { Body, Controller, Delete, Get, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser, AuthenticatedUser } from '../auth/current-user.decorator';
import { SavedViewsService } from './saved-views.service';
import { CreateSavedViewDto } from './dto/create-saved-view.dto';

@UseGuards(JwtAuthGuard)
@Controller('workspaces/:workspaceId/saved-views')
export class SavedViewsController {
  constructor(private readonly savedViewsService: SavedViewsService) {}

  @Post()
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Body() dto: CreateSavedViewDto,
  ) {
    return this.savedViewsService.create(user.userId, workspaceId, dto);
  }

  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.savedViewsService.findAllForWorkspace(user.userId, workspaceId);
  }

  @Get(':viewId')
  findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Param('viewId') viewId: string,
  ) {
    return this.savedViewsService.findOne(user.userId, workspaceId, viewId);
  }

  @Delete(':viewId')
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Param('viewId') viewId: string,
  ) {
    return this.savedViewsService.remove(user.userId, workspaceId, viewId);
  }
}
