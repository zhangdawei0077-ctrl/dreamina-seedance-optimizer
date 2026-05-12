import { Controller, Get, Post, Delete, Body, Param, Query, UseGuards, ParseIntPipe } from '@nestjs/common';
import { AuthGuard } from '../common/guards/auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/user.decorator';
import { PromptsService } from './prompts.service';
import { CreatePromptDto } from './dto/create-prompt.dto';
import { SubmitPromptDto } from './dto/submit-prompt.dto';

@Controller('api')
export class PromptsController {
  constructor(private readonly promptsService: PromptsService) {}

  @Post('prompts')
  @UseGuards(AuthGuard)
  create(@CurrentUser('id') userId: number, @Body() dto: CreatePromptDto) {
    return this.promptsService.create(userId, dto);
  }

  @Post('prompts/submit')
  @UseGuards(AuthGuard)
  submit(@CurrentUser('id') userId: number, @Body() dto: SubmitPromptDto) {
    return this.promptsService.submit(userId, dto);
  }

  @Get('prompts')
  @UseGuards(AuthGuard)
  listByUser(@CurrentUser('id') userId: number, @Query() query: any) {
    return this.promptsService.listByUser(userId, query);
  }

  @Get('prompts/:id')
  @UseGuards(AuthGuard)
  getById(@CurrentUser('id') userId: number, @Param('id', ParseIntPipe) id: number) {
    return this.promptsService.getById(userId, id);
  }

  @Delete('prompts/:id')
  @UseGuards(AuthGuard)
  delete(@CurrentUser('id') userId: number, @Param('id', ParseIntPipe) id: number) {
    return this.promptsService.delete(userId, id);
  }

  @Get('admin/prompts')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('admin')
  listAll(@Query() query: any) {
    return this.promptsService.listAll(query);
  }
}
