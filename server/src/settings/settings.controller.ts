import { Controller, Get, Put, Post, Body, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../common/guards/auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { SettingsService } from './settings.service';
import { UpdateSettingsDto } from './dto/update-settings.dto';
import { ReclassifyBodyDto } from './dto/reclassify-history.dto';

@Controller('api')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get('admin/settings')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('admin')
  getAll() {
    return this.settingsService.getAll();
  }

  @Put('admin/settings')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('admin')
  update(@Body() dto: UpdateSettingsDto) {
    return this.settingsService.update(dto.key, dto.value);
  }

  @Post('admin/settings/credit-type/reclassify-history')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('admin')
  reclassifyHistory(@Body() body: ReclassifyBodyDto) {
    return this.settingsService.reclassifyHistory((body.mappings || {}) as Record<string, string>);
  }

  @Get('plugin/config')
  getPluginConfig() {
    return this.settingsService.getPluginConfig();
  }
}
