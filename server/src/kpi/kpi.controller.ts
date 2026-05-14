import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../common/guards/auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/user.decorator';
import { KpiService } from './kpi.service';

@Controller('api/admin')
@UseGuards(AuthGuard, RolesGuard)
@Roles('leader')
export class KpiController {
  constructor(private readonly kpiService: KpiService) {}

  @Get('kpi/credits')
  getCredits(@CurrentUser() user: any, @Query() query: any) {
    return this.kpiService.getCredits(user, query.startDate, query.endDate);
  }

  @Get('credits/monitor')
  getMonitor(@CurrentUser() user: any, @Query() query: any) {
    return this.kpiService.getMonitor(user, query.groupId, query.startDate, query.endDate, query.platform);
  }

  @Get('credits/user/:userId/timeline')
  getUserTimeline(@Param('userId') userId: number, @Query() query: any) {
    return this.kpiService.getUserTimeline(userId, query.startDate, query.endDate);
  }

  @Get('credits/trends')
  getCreditsTrends(@CurrentUser() user: any) {
    return this.kpiService.getCreditsTrends(user);
  }

  @Get('efficiency/ranking')
  getEfficiencyRanking(@CurrentUser() user: any) {
    return this.kpiService.getEfficiencyRanking(user);
  }
}
