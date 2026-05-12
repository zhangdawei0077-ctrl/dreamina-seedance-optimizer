import { Controller, Get, Post, Query, Body, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../common/guards/auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/user.decorator';
import { CreditsService } from './credits.service';
import { ReportCreditsDto } from './dto/report-credits.dto';

@Controller('api')
export class CreditsController {
  constructor(private readonly creditsService: CreditsService) {}

  @Post('credits/report')
  @UseGuards(AuthGuard)
  report(@CurrentUser('id') userId: number, @Body() dto: ReportCreditsDto) {
    return this.creditsService.report(
      userId, dto.credits, dto.source,
      dto.dreamina_account || dto.account_id || undefined,
      dto.dreamina_account_name || undefined,
      dto.creditType, dto.platform,
    );
  }

  @Get('credits/latest')
  @UseGuards(AuthGuard)
  getLatest(@CurrentUser('id') userId: number) {
    return this.creditsService.getLatest(userId);
  }

  @Get('credits/history')
  @UseGuards(AuthGuard)
  getHistory(@CurrentUser('id') userId: number, @Query() query: any) {
    return this.creditsService.getHistory(userId, query.limit, query.offset);
  }

  @Get('credits/platforms')
  @UseGuards(AuthGuard)
  getPlatformCredits(@CurrentUser('id') userId: number) {
    return this.creditsService.getPlatformCredits(userId);
  }

  @Get('admin/credits')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('admin')
  adminCredits(@Query() query: any) {
    const { action, userId, limit, offset, account } = query;
    if (action === 'summary') return this.creditsService.getSummary();
    if (action === 'accounts') return this.creditsService.getSummaryByAccount();
    if (action === 'account-history' && account) return this.creditsService.getAccountHistory(account);
    if (action === 'user' && userId) return this.creditsService.getHistory(parseInt(userId, 10), limit, offset);
    return this.creditsService.getAllHistory(limit, offset);
  }
}
