import { Controller, Get, Post, Body, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../common/guards/auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/user.decorator';
import { WorkloadService } from './workload.service';
import { SaveWorkloadDto } from './dto/save-workload.dto';

@Controller('api')
@UseGuards(AuthGuard, RolesGuard)
@Roles('leader')
export class WorkloadController {
  constructor(private readonly workloadService: WorkloadService) {}

  @Get('workload')
  getWorkload(@CurrentUser() user: any, @Query() query: any) {
    return this.workloadService.getWorkload(user, query.date, query.groupId);
  }

  @Post('workload')
  saveWorkload(@CurrentUser('id') userId: number, @Body() dto: SaveWorkloadDto) {
    return this.workloadService.saveWorkload(userId, dto.date, dto.records);
  }

  @Get('team/members')
  getTeamMembers(@CurrentUser() user: any, @Query() query: any) {
    return this.workloadService.getTeamMembers(user, query.groupId);
  }

  @Get('team/stats')
  getTeamStats(@CurrentUser() user: any, @Query() query: any) {
    return this.workloadService.getTeamStats(user, query.groupId);
  }
}
