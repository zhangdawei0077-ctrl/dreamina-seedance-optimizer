import { Injectable, Inject, BadRequestException } from '@nestjs/common';
import { Pool } from 'pg';
import { DREAMINA_DOM_ONLY, DREAMINA_DOM_ONLY_CH } from '../common/constants';

@Injectable()
export class WorkloadService {
  constructor(@Inject('PG_POOL') private pool: Pool) {}

  async getWorkload(user: any, date?: string, groupId?: number) {
    const dateStr = date || new Date().toISOString().slice(0, 10);

    let gid = groupId ? groupId : null;
    if (!gid && user?.isLeader && !user?.isAdmin) {
      const gr = await this.pool.query('SELECT id FROM groups WHERE leader_id = $1', [user.id]);
      if (gr.rows.length > 0) gid = gr.rows[0].id;
    }

    let groupFilter = '';
    const params: any[] = [dateStr];
    let paramIdx = 2;

    if (gid) {
      groupFilter = `AND dw.group_id = $${paramIdx}`;
      params.push(gid);
      paramIdx++;
    }

    const result = await this.pool.query(`
      SELECT dw.id, dw.user_id, dw.group_id, dw.record_date, dw.img_count, dw.video_seconds, dw.note,
             u.username, u.real_name, u.is_leader,
             (SELECT COALESCE(SUM(ABS(change_amount)), 0) FROM credits_history
              WHERE user_id = dw.user_id AND created_at >= $1::date AND created_at < $1::date + INTERVAL '1 day' AND change_amount < 0 ${DREAMINA_DOM_ONLY}) AS day_credits,
             (SELECT COALESCE(SUM(ABS(change_amount)), 0) FROM credits_history
              WHERE user_id = dw.user_id AND created_at >= $1::date AND created_at < $1::date + INTERVAL '1 day' AND change_amount < 0 AND credit_type = 'image' ${DREAMINA_DOM_ONLY}) AS day_image_credits,
             (SELECT COALESCE(SUM(ABS(change_amount)), 0) FROM credits_history
              WHERE user_id = dw.user_id AND created_at >= $1::date AND created_at < $1::date + INTERVAL '1 day' AND change_amount < 0 AND credit_type = 'video' ${DREAMINA_DOM_ONLY}) AS day_video_credits
      FROM daily_workload dw
      JOIN users u ON u.id = dw.user_id
      WHERE dw.record_date = $1 ${groupFilter}
      ORDER BY u.real_name
    `, params);

    let members: any[] = [];
    if (gid) {
      const memberResult = await this.pool.query(
        'SELECT u.id AS user_id, u.username, u.real_name, u.is_leader FROM users u WHERE u.group_id = $1 ORDER BY u.real_name',
        [gid],
      );
      members = memberResult.rows;
    }

    return { ok: true, date: dateStr, records: result.rows, members };
  }

  async saveWorkload(userId: number, date: string, records: any[]) {
    if (!date || !records?.length) throw new BadRequestException('日期和记录不能为空。');

    // 48h edit window: only allow editing today and yesterday
    const dateObj = new Date(date + 'T00:00:00');
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 1);
    cutoff.setHours(0, 0, 0, 0);
    if (dateObj < cutoff) {
      throw new BadRequestException('仅可修改今天和昨天的记录。');
    }

    for (const r of records) {
      const groupResult = await this.pool.query('SELECT group_id FROM users WHERE id = $1', [r.userId]);
      const groupId = groupResult.rows[0]?.group_id || null;

      await this.pool.query(`
        INSERT INTO daily_workload (user_id, group_id, record_date, img_count, video_seconds, note, created_by)
        VALUES ($1, $2, $3::date, $4, $5, $6, $7)
        ON CONFLICT (user_id, record_date) DO UPDATE SET
          img_count = EXCLUDED.img_count, video_seconds = EXCLUDED.video_seconds,
          note = EXCLUDED.note, created_by = EXCLUDED.created_by,
          updated_at = NOW()
      `, [r.userId, groupId, date, r.imgCount || 0, r.videoSeconds || 0, r.note || null, userId]);
    }

    return { ok: true };
  }

  async getTeamMembers(user: any, groupId?: number) {
    let gid = groupId ? groupId : null;
    if (!gid && user?.isLeader) {
      const gr = await this.pool.query('SELECT id FROM groups WHERE leader_id = $1', [user.id]);
      if (gr.rows.length > 0) gid = gr.rows[0].id;
    }

    if (!gid) return { ok: true, group: null, members: [] };

    const groupResult = await this.pool.query('SELECT id, name, leader_id FROM groups WHERE id = $1', [gid]);
    if (groupResult.rows.length === 0) return { ok: true, group: null, members: [] };
    const group = groupResult.rows[0];

    const membersResult = await this.pool.query(
      `SELECT u.id AS user_id, u.username, u.real_name, u.is_leader, u.group_id,
              (SELECT created_at FROM credits_history WHERE user_id = u.id ORDER BY created_at DESC LIMIT 1) AS last_credit_time
       FROM users u WHERE u.group_id = $1 ORDER BY u.real_name`,
      [gid],
    );

    const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000);
    const members = membersResult.rows.map(m => ({
      ...m,
      online: m.last_credit_time ? new Date(m.last_credit_time) > tenMinAgo : false,
    }));

    return { ok: true, group, members };
  }

  async getTeamStats(user: any, groupId?: number) {
    let gid = groupId ? groupId : null;
    if (!gid && user?.isLeader) {
      const gr = await this.pool.query('SELECT id FROM groups WHERE leader_id = $1', [user.id]);
      if (gr.rows.length > 0) gid = gr.rows[0].id;
    }

    if (!gid) return { ok: true, stats: {} };

    const result = await this.pool.query(`
      SELECT COUNT(*) AS total_members,
        (SELECT COUNT(*) FROM users WHERE group_id = $1 AND is_leader = TRUE) AS leader_count,
        (SELECT COALESCE(SUM(ABS(change_amount)), 0) FROM credits_history ch
         JOIN users u ON u.id = ch.user_id WHERE u.group_id = $1 AND ch.created_at >= CURRENT_DATE AND ch.change_amount < 0 ${DREAMINA_DOM_ONLY_CH}) AS today_credits,
        (SELECT COALESCE(SUM(ABS(change_amount)), 0) FROM credits_history ch
         JOIN users u ON u.id = ch.user_id WHERE u.group_id = $1 AND ch.created_at >= DATE_TRUNC('month', CURRENT_DATE) AND ch.change_amount < 0 ${DREAMINA_DOM_ONLY_CH}) AS month_credits
      FROM users WHERE group_id = $1
    `, [gid]);

    return { ok: true, stats: result.rows[0] };
  }
}
