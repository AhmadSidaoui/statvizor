import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser, AuthenticatedUser } from '../auth/current-user.decorator';
import { DataService } from './data.service';
import { CreateSignalDto } from './dto/create-signal.dto';
import { UpdateSignalDto } from './dto/update-signal.dto';
import { CreateEntityDto } from './dto/create-entity.dto';
import { UpsertManualValueDto } from './dto/upsert-manual-value.dto';

@UseGuards(JwtAuthGuard)
@Controller('workspaces/:workspaceId')
export class DataController {
  constructor(private readonly dataService: DataService) {}

  @Get('signals')
  listSignals(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.dataService.listSignals(user.userId, workspaceId);
  }

  @Post('signals')
  createSignal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Body() dto: CreateSignalDto,
  ) {
    return this.dataService.createSignal(user.userId, workspaceId, dto);
  }

  @Patch('signals/:signalId')
  updateSignal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Param('signalId') signalId: string,
    @Body() dto: UpdateSignalDto,
  ) {
    return this.dataService.updateSignal(user.userId, workspaceId, signalId, dto);
  }

  @Get('signals/:signalId/trend')
  getSignalTrend(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Param('signalId') signalId: string,
    @Query('days') days?: string,
    @Query('displayUnit') displayUnit?: string,
  ) {
    return this.dataService.getSignalTrend(
      user.userId,
      workspaceId,
      signalId,
      days ? Number(days) : undefined,
      displayUnit,
    );
  }

  @Delete('signals/:signalId')
  deleteSignal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Param('signalId') signalId: string,
  ) {
    return this.dataService.deleteSignal(user.userId, workspaceId, signalId);
  }

  @Get('entities')
  listEntities(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Query('signalId') signalId?: string,
    @Query('search') search?: string,
    @Query('limit') limit?: string,
    @Query('type') type?: string,
  ) {
    return this.dataService.listEntities(user.userId, workspaceId, signalId, {
      search,
      limit: limit ? Number(limit) : undefined,
      type,
    });
  }

  @Post('entities')
  createEntity(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Body() dto: CreateEntityDto,
  ) {
    return this.dataService.createEntity(user.userId, workspaceId, dto);
  }

  @Get('entity-types')
  listEntityTypes(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.dataService.listEntityTypes(user.userId, workspaceId);
  }

  @Put('manual-values')
  upsertManualValue(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Body() dto: UpsertManualValueDto,
  ) {
    return this.dataService.upsertManualValue(user.userId, workspaceId, dto);
  }

  @Delete('entities/:entityId')
  deleteEntity(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Param('entityId') entityId: string,
    @Query('cascadeChildren') cascadeChildren?: string,
  ) {
    return this.dataService.deleteEntity(user.userId, workspaceId, entityId, cascadeChildren === 'true');
  }

  @Get('values')
  listValues(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Query('signalId') signalId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('entities') entities?: string,
    @Query('displayUnit') displayUnit?: string,
  ) {
    return this.dataService.listValues(
      user.userId,
      workspaceId,
      signalId,
      {
        from,
        to,
        entityIds: entities ? entities.split(',').filter(Boolean) : undefined,
      },
      displayUnit,
    );
  }

  @Get('financial-summary')
  getFinancialSummary(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('displayUnit') displayUnit?: string,
    @Query('entityType') entityType?: string,
  ) {
    // Defensive fallback (trailing 30 days) if the caller omits the window —
    // the dashboard always sends an explicit range for the period it picked.
    // `from`/`to` arrive as bare "YYYY-MM-DD" dates — pinning them to the
    // start/end of that day (rather than trusting new Date(...)'s midnight
    // default for both) matters once from and to can be the *same* calendar
    // date (a single-day scope): without this, both would parse to the same
    // midnight instant, collapsing the "previous period" window to zero.
    const toDate = to ? new Date(`${to}T23:59:59.999Z`) : new Date();
    const fromDate = from ? new Date(`${from}T00:00:00.000Z`) : new Date(toDate.getTime() - 30 * 24 * 60 * 60 * 1000);
    return this.dataService.getFinancialSummary(user.userId, workspaceId, fromDate, toDate, displayUnit, entityType);
  }

  @Get('revenue-history')
  getRevenueHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Query('displayUnit') displayUnit?: string,
  ) {
    return this.dataService.getRevenueHistory(user.userId, workspaceId, displayUnit);
  }

  @Get('inventory-summary')
  getInventorySummary(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.dataService.getInventorySummary(user.userId, workspaceId);
  }

  @Get('static-entity-types')
  listStaticEntityTypes(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.dataService.listStaticEntityTypes(user.userId, workspaceId);
  }

  @Get('static-data')
  getStaticData(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Query('entityType') entityType: string,
    @Query('displayUnit') displayUnit?: string,
  ) {
    return this.dataService.getStaticData(user.userId, workspaceId, entityType, displayUnit);
  }
}
