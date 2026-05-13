import { Injectable, BadRequestException, InternalServerErrorException } from '@nestjs/common';

@Injectable()
export class OptimizeService {
  async optimize(messages: any[], stream: boolean) {
    if (!messages?.length) {
      throw new BadRequestException('messages 不能为空。');
    }

    const apiKey = process.env.DOUBAO_API_KEY || '';
    if (!apiKey) {
      throw new InternalServerErrorException('后端未配置豆包 API Key，请检查 .env 文件。');
    }

    const baseUrl = (process.env.DOUBAO_BASE_URL || 'https://ark.cn-beijing.volces.com/api/v3').replace(/\/+$/, '');
    const model = process.env.DOUBAO_MODEL || 'doubao-seed-2-0-pro';
    const endpoint = `${baseUrl}/chat/completions`;

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        max_tokens: 2000,
        stream: !!stream,
        messages,
      }),
    });

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      const message = data?.error?.message || data?.message || `豆包 API 错误 ${response.status}`;
      throw new BadRequestException(message);
    }

    if (!stream) {
      const data = await response.json();
      return { content: data?.choices?.[0]?.message?.content || '' };
    }

    return { reader: response.body!.getReader() };
  }
}
