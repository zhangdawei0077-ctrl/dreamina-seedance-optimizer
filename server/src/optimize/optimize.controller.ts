import { Controller, Post, Body, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { AuthGuard } from '../common/guards/auth.guard';
import { OptimizeService } from './optimize.service';
import { OptimizeDto } from './dto/optimize.dto';

@Controller('api')
export class OptimizeController {
  constructor(private readonly optimizeService: OptimizeService) {}

  @Post('optimize')
  @UseGuards(AuthGuard)
  async optimize(@Body() dto: OptimizeDto, @Res() res: Response) {
    try {
      const result = await this.optimizeService.optimize(dto.messages, dto.stream ?? false);

      if (!result.stream) {
        const data = await result.response.json();
        return res.json({ ok: true, content: data?.choices?.[0]?.message?.content || '' });
      }

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');

      const reader = result.response.body!.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          res.write(value);
        }
        res.end();
      } catch {
        if (!res.headersSent) {
          res.status(500).json({ error: '流式传输中断。' });
        } else {
          res.end();
        }
      }
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message });
    }
  }
}
