import { Body, Controller, Delete, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser, AuthenticatedUser } from '../auth/current-user.decorator';
import { UnitsService } from './units.service';
import { CreateUnitDto } from './dto/create-unit.dto';
import { CreateUnitRateDto } from './dto/create-unit-rate.dto';

@UseGuards(JwtAuthGuard)
@Controller('workspaces/:workspaceId')
export class UnitsController {
  constructor(private readonly unitsService: UnitsService) {}

  @Get('units')
  listUnits(@CurrentUser() user: AuthenticatedUser, @Param('workspaceId') workspaceId: string) {
    return this.unitsService.listUnits(user.userId, workspaceId);
  }

  @Post('units')
  createUnit(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Body() dto: CreateUnitDto,
  ) {
    return this.unitsService.createUnit(user.userId, workspaceId, dto);
  }

  @Delete('units/:unitId')
  deleteUnit(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Param('unitId') unitId: string,
  ) {
    return this.unitsService.deleteUnit(user.userId, workspaceId, unitId);
  }

  @Get('unit-rates')
  listRates(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Query('fromCode') fromCode?: string,
    @Query('toCode') toCode?: string,
  ) {
    return this.unitsService.listRates(user.userId, workspaceId, fromCode, toCode);
  }

  @Post('unit-rates')
  createRate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Body() dto: CreateUnitRateDto,
  ) {
    return this.unitsService.createRate(user.userId, workspaceId, dto);
  }

  @Delete('unit-rates/:rateId')
  deleteRate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Param('rateId') rateId: string,
  ) {
    return this.unitsService.deleteRate(user.userId, workspaceId, rateId);
  }

  @Get('unit-targets')
  convertibleTargets(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId') workspaceId: string,
    @Query('from') from: string,
  ) {
    return this.unitsService.convertibleTargets(workspaceId, from, user.userId);
  }
}
