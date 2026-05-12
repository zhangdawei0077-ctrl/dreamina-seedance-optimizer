import { Injectable, Inject, NotFoundException, BadRequestException } from '@nestjs/common';
import { Pool } from 'pg';
import { CreatePromptDto } from './dto/create-prompt.dto';
import { SubmitPromptDto } from './dto/submit-prompt.dto';

@Injectable()
export class PromptsService {
  constructor(@Inject('PG_POOL') private pool: Pool) {}

  async create(userId: number, dto: CreatePromptDto) {
    const { templateId, originalPrompt, optimizedPrompt, model } = dto;
    if (!originalPrompt || !optimizedPrompt) {
      throw new BadRequestException('原始提示词和优化后提示词不能为空。');
    }
    const result = await this.pool.query(
      `INSERT INTO prompts (user_id, template_id, original_prompt, optimized_prompt, model)
       VALUES ($1, $2, $3, $4, $5) RETURNING id, template_id, original_prompt, optimized_prompt, model, created_at`,
      [userId, templateId || null, originalPrompt, optimizedPrompt, model || null],
    );
    return { ok: true, prompt: result.rows[0] };
  }

  async submit(userId: number, dto: SubmitPromptDto) {
    const { originalPrompt, optimizedPrompt, submittedPrompt, templateId, model, images } = dto;
    if (!submittedPrompt && (!images || !images.length)) {
      throw new BadRequestException('提示词和图片不能同时为空。');
    }

    const result = await this.pool.query(
      `INSERT INTO prompts (user_id, template_id, original_prompt, optimized_prompt, submitted_prompt, model)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [userId, templateId || null, originalPrompt || submittedPrompt, optimizedPrompt || null, submittedPrompt, model || null],
    );
    const promptId = result.rows[0].id;

    if (Array.isArray(images) && images.length > 0) {
      const seenTags = new Set<string>();
      for (const img of images) {
        const tag = img.referenceTag || 'default';
        if (seenTags.has(tag)) continue;
        seenTags.add(tag);
        if (!img.imageData) continue;
        await this.pool.query(
          `INSERT INTO prompt_images (prompt_id, reference_tag, image_data, mime_type) VALUES ($1, $2, $3, $4)
           ON CONFLICT (prompt_id, reference_tag) DO NOTHING`,
          [promptId, tag, img.imageData, img.mimeType || 'image/png'],
        );
      }
    }

    return { ok: true, promptId };
  }

  async listByUser(userId: number, query: any) {
    const page = Math.max(1, parseInt(query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(query.limit, 10) || 20));
    const offset = (page - 1) * limit;

    const countResult = await this.pool.query('SELECT COUNT(*) FROM prompts WHERE user_id = $1', [userId]);
    const total = parseInt(countResult.rows[0].count, 10);

    const result = await this.pool.query(
      `SELECT id, template_id, original_prompt, optimized_prompt, submitted_prompt, model, created_at
       FROM prompts WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
      [userId, limit, offset],
    );

    return { ok: true, prompts: result.rows, total, page, limit };
  }

  async getById(userId: number, id: number) {
    const result = await this.pool.query(
      'SELECT id, template_id, original_prompt, optimized_prompt, submitted_prompt, model, created_at FROM prompts WHERE id = $1 AND user_id = $2',
      [id, userId],
    );
    if (result.rows.length === 0) {
      throw new NotFoundException('未找到该记录。');
    }

    const images = await this.pool.query(
      'SELECT id, reference_tag, image_data, mime_type FROM prompt_images WHERE prompt_id = $1',
      [id],
    );

    return { ok: true, prompt: result.rows[0], images: images.rows };
  }

  async delete(userId: number, id: number) {
    const result = await this.pool.query(
      'DELETE FROM prompts WHERE id = $1 AND user_id = $2 RETURNING id',
      [id, userId],
    );
    if (result.rows.length === 0) {
      throw new NotFoundException('未找到该记录。');
    }
    return { ok: true };
  }

  async listAll(query: any) {
    const page = Math.max(1, parseInt(query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 50));
    const offset = (page - 1) * limit;
    const search = String(query.search || '').trim();
    const userId = query.userId ? parseInt(query.userId, 10) : null;
    const groupId = query.groupId ? parseInt(query.groupId, 10) : null;
    const noImages = query.noImages === '1';

    let whereClause = '';
    const params: any[] = [];
    let paramIndex = 1;

    if (userId) {
      whereClause = `WHERE p.user_id = $${paramIndex}`;
      params.push(userId);
      paramIndex++;
    }
    if (groupId) {
      const clause = `u.group_id = $${paramIndex}`;
      whereClause = whereClause ? `${whereClause} AND ${clause}` : `WHERE ${clause}`;
      params.push(groupId);
      paramIndex++;
    }
    if (search) {
      const pattern = `%${search}%`;
      const searchClause = `u.username ILIKE $${paramIndex} OR p.original_prompt ILIKE $${paramIndex + 1} OR p.optimized_prompt ILIKE $${paramIndex + 2} OR p.submitted_prompt ILIKE $${paramIndex + 3}`;
      whereClause = whereClause ? `${whereClause} AND (${searchClause})` : `WHERE (${searchClause})`;
      params.push(pattern, pattern, pattern, pattern);
      paramIndex += 4;
    }

    const countResult = await this.pool.query(
      `SELECT COUNT(*) FROM prompts p JOIN users u ON p.user_id = u.id ${whereClause}`,
      params,
    );
    const total = parseInt(countResult.rows[0].count, 10);

    const queryParams = [...params, limit, offset];
    const result = await this.pool.query(
      `SELECT p.id, p.user_id, p.template_id, p.original_prompt, p.optimized_prompt, p.submitted_prompt, p.model, p.created_at, u.username, u.real_name, u.group_id, g.name AS group_name
       FROM prompts p JOIN users u ON p.user_id = u.id LEFT JOIN groups g ON g.id = u.group_id
       ${whereClause}
       ORDER BY p.created_at DESC LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`,
      queryParams,
    );

    const promptIds = result.rows.map(r => r.id);
    let imagesMap: Record<number, any[]> = {};
    if (promptIds.length > 0) {
      const imgResult = await this.pool.query(
        noImages
          ? 'SELECT prompt_id, reference_tag FROM prompt_images WHERE prompt_id = ANY($1)'
          : 'SELECT prompt_id, reference_tag, image_data, mime_type FROM prompt_images WHERE prompt_id = ANY($1)',
        [promptIds],
      );
      for (const img of imgResult.rows) {
        if (!imagesMap[img.prompt_id]) imagesMap[img.prompt_id] = [];
        imagesMap[img.prompt_id].push(img);
      }
    }

    const promptsWithImages = result.rows.map(r => ({
      ...r,
      images: imagesMap[r.id] || [],
    }));

    return { ok: true, prompts: promptsWithImages, total, page, limit };
  }
}
