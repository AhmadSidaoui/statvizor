import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser, AuthenticatedUser } from '../auth/current-user.decorator';
import { SourcesService } from './sources.service';
import { CreateSourceDto } from './dto/create-source.dto';
import { UpdateSourceDto } from './dto/update-source.dto';
import { RunSourceDto } from './dto/run-source.dto';
import { UpdateScheduleDto } from './dto/update-schedule.dto';

@UseGuards(JwtAuthGuard)
@Controller('workspaces/:workspaceId/sources')
export class SourcesController {
  constructor(private readonly sourcesService: SourcesService) {}

  @Post()
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Body() dto: CreateSourceDto,
  ) {
    return this.sourcesService.create(user.userId, workspaceId, dto);
  }

  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.sourcesService.findAllForWorkspace(user.userId, workspaceId);
  }

  @Get(':sourceId')
  findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Param('sourceId') sourceId: string,
  ) {
    return this.sourcesService.findOne(user.userId, workspaceId, sourceId);
  }

  @Patch(':sourceId')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Param('sourceId') sourceId: string,
    @Body() dto: UpdateSourceDto,
  ) {
    return this.sourcesService.update(user.userId, workspaceId, sourceId, dto);
  }

  @Delete(':sourceId')
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Param('sourceId') sourceId: string,
  ) {
    return this.sourcesService.remove(user.userId, workspaceId, sourceId);
  }

  @Post(':sourceId/run')
  run(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Param('sourceId') sourceId: string,
    @Body() dto: RunSourceDto,
  ) {
    return this.sourcesService.run(user.userId, workspaceId, sourceId, dto.mode ?? 'full');
  }

  @Patch(':sourceId/schedule')
  updateSchedule(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Param('sourceId') sourceId: string,
    @Body() dto: UpdateScheduleDto,
  ) {
    return this.sourcesService.updateSchedule(user.userId, workspaceId, sourceId, dto);
  }
}
