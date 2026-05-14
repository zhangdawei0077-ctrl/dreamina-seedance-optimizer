import { Injectable, Inject, BadRequestException } from '@nestjs/common';
import { Pool } from 'pg';
import { DREAMINA_DOM_ONLY, DREAMINA_DOM_ONLY_CH } from '../common/constants';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function validateDate(val: string | undefined, name: string) {
  if (val !== undefined && !DATE_RE.test(val)) {
    throw new BadRequestException(`${name} 格式无效，需为 YYYY-MM-DD`);
  }
}

@Injectable()
export class KpiService {
  constructor(@Inject('PG_POOL') private pool: Pool) {}

  async getCredits(user: any, startDate?: string, endDate?: string) {
    validateDate(startDate, 'startDate');
    validateDate(endDate, 'endDate');

    const dayStart = startDate ? `'${startDate}'::date` : 'CURRENT_DATE';
    const dayEnd = startDate && endDate ? `'${endDate}'::date + INTERVAL '1 day'` : (startDate ? `'${startDate}'::date + INTERVAL '1 day'` : "CURRENT_DATE + INTERVAL '1 day'");
    const monthStart = startDate ? `'${startDate}'::date` : "DATE_TRUNC('month', CURRENT_DATE)";

    let groupMembers: number[] | null = null;
    let leaderGroupId: number | null = null;
    if (user?.isLeader && !user?.isAdmin) {
      const gr = await this.pool.query('SELECT id FROM groups WHERE leader_id = $1', [user.id]);
      if (gr.rows.length > 0) {
        leaderGroupId = gr.rows[0].id;
        const mr = await this.pool.query('SELECT id FROM users WHERE group_id = $1', [leaderGroupId]);
        groupMembers = mr.rows.map(r => r.id);
      }
    }
    const userFilter = groupMembers ? `AND user_id = ANY(ARRAY[${groupMembers.join(',')}])` : '';

    const todayResult = await this.pool.query(
      `SELECT COALESCE(SUM(ABS(change_amount)), 0) AS val FROM credits_history WHERE created_at >= ${dayStart} AND created_at < ${dayEnd} AND change_amount < 0 ${DREAMINA_DOM_ONLY} ${userFilter}`,
    );
    const todayTotal = parseInt(todayResult.rows[0].val, 10);

    const todayByType = await this.pool.query(
      `SELECT COALESCE(SUM(ABS(change_amount)), 0) AS val, credit_type FROM credits_history WHERE created_at >= ${dayStart} AND created_at < ${dayEnd} AND change_amount < 0 ${DREAMINA_DOM_ONLY} ${userFilter} GROUP BY credit_type`,
    );
    const todayImage = parseInt(todayByType.rows.find(r => r.credit_type === 'image')?.val || 0, 10);
    const todayVideo = parseInt(todayByType.rows.find(r => r.credit_type === 'video')?.val || 0, 10);

    const yestResult = await this.pool.query(
      `SELECT COALESCE(SUM(ABS(change_amount)), 0) AS val FROM credits_history WHERE created_at >= CURRENT_DATE - INTERVAL '1 day' AND created_at < CURRENT_DATE AND change_amount < 0 ${DREAMINA_DOM_ONLY} ${userFilter}`,
    );
    const yesterdayTotal = parseInt(yestResult.rows[0].val, 10);

    const monthResult = await this.pool.query(
      `SELECT COALESCE(SUM(ABS(change_amount)), 0) AS val FROM credits_history WHERE created_at >= ${monthStart} AND change_amount < 0 ${DREAMINA_DOM_ONLY} ${userFilter}`,
    );
    const monthTotal = parseInt(monthResult.rows[0].val, 10);

    const monthByType = await this.pool.query(
      `SELECT COALESCE(SUM(ABS(change_amount)), 0) AS val, credit_type FROM credits_history WHERE created_at >= ${monthStart} AND change_amount < 0 ${DREAMINA_DOM_ONLY} ${userFilter} GROUP BY credit_type`,
    );
    const monthImage = parseInt(monthByType.rows.find(r => r.credit_type === 'image')?.val || 0, 10);
    const monthVideo = parseInt(monthByType.rows.find(r => r.credit_type === 'video')?.val || 0, 10);

    const lastMonthResult = await this.pool.query(
      `SELECT COALESCE(SUM(ABS(change_amount)), 0) AS val FROM credits_history WHERE created_at >= DATE_TRUNC('month', CURRENT_DATE - INTERVAL '1 month') AND created_at < DATE_TRUNC('month', CURRENT_DATE) AND change_amount < 0 ${DREAMINA_DOM_ONLY} ${userFilter}`,
    );
    const lastMonthTotal = parseInt(lastMonthResult.rows[0].val, 10);

    const byGroupFilter = leaderGroupId ? `AND u.group_id = ${leaderGroupId}` : '';
    const groupResult = await this.pool.query(`
      SELECT u.group_id, g.name AS group_name,
        COALESCE(SUM(ABS(ch.change_amount)) FILTER (WHERE ch.created_at >= ${dayStart} AND ch.created_at < ${dayEnd} AND ch.change_amount < 0 ${DREAMINA_DOM_ONLY_CH}), 0) AS today,
        COALESCE(SUM(ABS(ch.change_amount)) FILTER (WHERE ch.created_at >= ${monthStart} AND ch.change_amount < 0 ${DREAMINA_DOM_ONLY_CH}), 0) AS month,
        COALESCE(SUM(ABS(ch.change_amount)) FILTER (WHERE ch.created_at >= ${dayStart} AND ch.created_at < ${dayEnd} AND ch.change_amount < 0 AND ch.credit_type = 'image' ${DREAMINA_DOM_ONLY_CH}), 0) AS today_image,
        COALESCE(SUM(ABS(ch.change_amount)) FILTER (WHERE ch.created_at >= ${dayStart} AND ch.created_at < ${dayEnd} AND ch.change_amount < 0 AND ch.credit_type = 'video' ${DREAMINA_DOM_ONLY_CH}), 0) AS today_video,
        COALESCE(SUM(ABS(ch.change_amount)) FILTER (WHERE ch.created_at >= ${monthStart} AND ch.change_amount < 0 AND ch.credit_type = 'image' ${DREAMINA_DOM_ONLY_CH}), 0) AS month_image,
        COALESCE(SUM(ABS(ch.change_amount)) FILTER (WHERE ch.created_at >= ${monthStart} AND ch.change_amount < 0 AND ch.credit_type = 'video' ${DREAMINA_DOM_ONLY_CH}), 0) AS month_video
      FROM users u JOIN groups g ON g.id = u.group_id
      LEFT JOIN credits_history ch ON ch.user_id = u.id
      WHERE u.group_id IS NOT NULL ${byGroupFilter}
      GROUP BY u.group_id, g.name ORDER BY month DESC
    `);

    const todayChange = yesterdayTotal > 0 ? (((todayTotal - yesterdayTotal) / yesterdayTotal) * 100).toFixed(0) : todayTotal > 0 ? 100 : 0;
    const monthChange = lastMonthTotal > 0 ? (((monthTotal - lastMonthTotal) / lastMonthTotal) * 100).toFixed(0) : monthTotal > 0 ? 100 : 0;

    return {
      ok: true,
      todayTotal, todayImage, todayVideo, yesterdayTotal, todayChange: todayChange + '%',
      monthTotal, monthImage, monthVideo, lastMonthTotal, monthChange: monthChange + '%',
      byGroup: groupResult.rows,
    };
  }

  async getMonitor(user: any, groupId?: number, startDate?: string, endDate?: string, platform?: string) {
    validateDate(startDate, 'startDate');
    validateDate(endDate, 'endDate');

    let gid = groupId ? groupId : null;
    if (!gid && user?.isLeader && !user?.isAdmin) {
      const gr = await this.pool.query('SELECT id FROM groups WHERE leader_id = $1', [user.id]);
      if (gr.rows.length > 0) gid = gr.rows[0].id;
    }
    const todayStart = startDate ? `'${startDate}'::date` : 'CURRENT_DATE';
    const todayEnd = startDate && endDate ? `'${endDate}'::date + INTERVAL '1 day'` : (startDate ? `'${startDate}'::date + INTERVAL '1 day'` : "CURRENT_DATE + INTERVAL '1 day'");
    const accumStart = startDate ? `'${startDate}'::date` : "DATE_TRUNC('month', CURRENT_DATE)";

    if (platform && !['dreamina', 'libtv', 'lovart'].includes(platform)) {
      throw new BadRequestException('platform 必须是 dreamina、libtv 或 lovart');
    }
    const platformFilter = platform ? `AND platform = '${platform}'` : '';

    let groupFilter = '';
    const params: any[] = [];
    if (gid) {
      groupFilter = 'WHERE u.group_id = $1';
      params.push(gid);
    }

    const result = await this.pool.query(`
      SELECT u.id AS user_id, u.username, u.real_name, u.group_id, u.is_leader, g.name AS group_name,
        (SELECT COALESCE(SUM(ABS(change_amount)), 0) FROM credits_history WHERE user_id = u.id AND created_at >= ${todayStart} AND created_at < ${todayEnd} AND change_amount < 0 ${DREAMINA_DOM_ONLY} ${platformFilter}) AS period_credits,
        (SELECT COALESCE(SUM(ABS(change_amount)), 0) FROM credits_history WHERE user_id = u.id AND created_at >= ${accumStart} AND change_amount < 0 ${DREAMINA_DOM_ONLY} ${platformFilter}) AS total_credits,
        (SELECT COALESCE(SUM(ABS(change_amount)), 0) FROM credits_history WHERE user_id = u.id AND created_at >= ${todayStart} AND created_at < ${todayEnd} AND change_amount < 0 AND credit_type = 'image' ${DREAMINA_DOM_ONLY} ${platformFilter}) AS period_image,
        (SELECT COALESCE(SUM(ABS(change_amount)), 0) FROM credits_history WHERE user_id = u.id AND created_at >= ${todayStart} AND created_at < ${todayEnd} AND change_amount < 0 AND credit_type = 'video' ${DREAMINA_DOM_ONLY} ${platformFilter}) AS period_video,
        (SELECT COALESCE(SUM(ABS(change_amount)), 0) FROM credits_history WHERE user_id = u.id AND created_at >= ${accumStart} AND change_amount < 0 AND credit_type = 'image' ${DREAMINA_DOM_ONLY} ${platformFilter}) AS total_image,
        (SELECT COALESCE(SUM(ABS(change_amount)), 0) FROM credits_history WHERE user_id = u.id AND created_at >= ${accumStart} AND change_amount < 0 AND credit_type = 'video' ${DREAMINA_DOM_ONLY} ${platformFilter}) AS total_video,
        (SELECT credits FROM credits_history WHERE user_id = u.id ORDER BY created_at DESC LIMIT 1) AS current_credits,
        (SELECT created_at FROM credits_history WHERE user_id = u.id ORDER BY created_at DESC LIMIT 1) AS last_check
      FROM users u LEFT JOIN groups g ON g.id = u.group_id
      ${groupFilter}
      ORDER BY total_credits DESC NULLS LAST
    `, params);

    const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000);
    const users = result.rows.map(r => ({
      ...r,
      online: r.last_check ? new Date(r.last_check) > tenMinAgo : false,
      yesterday_efficiency: null,
      month_avg_efficiency: null,
    }));

    return { ok: true, users };
  }

  async getUserTimeline(userId: number, startDate?: string, endDate?: string) {
    let dateFilter: string;
    let params: any[];
    if (startDate && endDate) {
      dateFilter = "WHERE user_id = $1 AND created_at >= $2::date AND created_at < $3::date + INTERVAL '1 day'";
      params = [userId, startDate, endDate];
    } else if (startDate) {
      dateFilter = 'WHERE user_id = $1 AND created_at >= $2::date';
      params = [userId, startDate];
    } else {
      dateFilter = 'WHERE user_id = $1';
      params = [userId];
    }

    const dailyResult = await this.pool.query(
      `SELECT TO_CHAR(created_at, 'MM-DD') AS date,
        COALESCE(SUM(ABS(change_amount)) FILTER (WHERE change_amount < 0 ${DREAMINA_DOM_ONLY}), 0) AS total_used,
        COALESCE(SUM(ABS(change_amount)) FILTER (WHERE change_amount < 0 AND credit_type = 'image' ${DREAMINA_DOM_ONLY}), 0) AS image_used,
        COALESCE(SUM(ABS(change_amount)) FILTER (WHERE change_amount < 0 AND credit_type = 'video' ${DREAMINA_DOM_ONLY}), 0) AS video_used,
        COUNT(*) FILTER (WHERE change_amount < 0 ${DREAMINA_DOM_ONLY}) AS record_count
       FROM credits_history ${dateFilter}
       GROUP BY TO_CHAR(created_at, 'MM-DD') ORDER BY date DESC`,
      params,
    );

    const rangeResult = await this.pool.query(
      `SELECT COALESCE(SUM(ABS(change_amount)) FILTER (WHERE change_amount < 0 ${DREAMINA_DOM_ONLY}), 0) AS total_used,
        COALESCE(SUM(ABS(change_amount)) FILTER (WHERE change_amount < 0 AND credit_type = 'image' ${DREAMINA_DOM_ONLY}), 0) AS image_used,
        COALESCE(SUM(ABS(change_amount)) FILTER (WHERE change_amount < 0 AND credit_type = 'video' ${DREAMINA_DOM_ONLY}), 0) AS video_used
       FROM credits_history ${dateFilter}`,
      params,
    );

    const summary = rangeResult.rows[0];
    return {
      ok: true,
      startDate: startDate || new Date().toISOString().slice(0, 10),
      endDate: endDate || new Date().toISOString().slice(0, 10),
      totalUsed: parseInt(summary.total_used, 10) || 0,
      totalImage: parseInt(summary.image_used, 10) || 0,
      totalVideo: parseInt(summary.video_used, 10) || 0,
      daily: dailyResult.rows.map(r => ({
        date: r.date,
        total: parseInt(r.total_used, 10),
        image: parseInt(r.image_used, 10),
        video: parseInt(r.video_used, 10),
        count: parseInt(r.record_count, 10),
      })),
    };
  }

  async getEfficiencyRanking(user: any) {
    const monthStart = "DATE_TRUNC('month', CURRENT_DATE)";

    let groupFilter = '';
    const params: any[] = [];
    if (user?.isLeader && !user?.isAdmin) {
      const gr = await this.pool.query('SELECT id FROM groups WHERE leader_id = $1', [user.id]);
      if (gr.rows.length > 0) {
        groupFilter = 'AND u.group_id = $1';
        params.push(gr.rows[0].id);
      }
    }

    const result = await this.pool.query(`
      SELECT u.id AS user_id, u.username, u.real_name, u.group_id, g.name AS group_name,
        (SELECT COALESCE(SUM(img_count), 0) FROM daily_workload WHERE user_id = u.id AND record_date >= ${monthStart}) AS month_images,
        (SELECT COALESCE(SUM(video_seconds), 0) FROM daily_workload WHERE user_id = u.id AND record_date >= ${monthStart}) AS month_video_seconds,
        (SELECT COALESCE(SUM(ABS(change_amount)), 0) FROM credits_history WHERE user_id = u.id AND created_at >= ${monthStart} AND change_amount < 0 AND credit_type = 'image' ${DREAMINA_DOM_ONLY}) AS month_image_credits,
        (SELECT COALESCE(SUM(ABS(change_amount)), 0) FROM credits_history WHERE user_id = u.id AND created_at >= ${monthStart} AND change_amount < 0 AND credit_type = 'video' ${DREAMINA_DOM_ONLY}) AS month_video_credits,
        (SELECT COALESCE(SUM(ABS(change_amount)), 0) FROM credits_history WHERE user_id = u.id AND created_at >= ${monthStart} AND change_amount < 0 ${DREAMINA_DOM_ONLY}) AS month_total_credits
      FROM users u LEFT JOIN groups g ON g.id = u.group_id
      WHERE u.is_admin = false ${groupFilter}
      ORDER BY month_total_credits DESC NULLS LAST
    `, params);

    const ranking = result.rows.map(r => {
      const totalCredits = parseInt(r.month_total_credits) || 0;
      const images = parseInt(r.month_images) || 0;
      const videoSec = parseInt(r.month_video_seconds) || 0;
      return {
        user_id: r.user_id, username: r.username, real_name: r.real_name,
        group_id: r.group_id, group_name: r.group_name, month_images: images, month_video_seconds: videoSec,
        month_total_credits: totalCredits,
        img_eff: totalCredits > 0 ? (images / totalCredits) : 0,
        vid_eff: totalCredits > 0 ? (videoSec / totalCredits) : 0,
      };
    });

    ranking.sort((a, b) => b.img_eff - a.img_eff);
    return { ok: true, ranking };
  }

  async getCreditsTrends(user: any) {
    let groupFilter = '';
    const params: any[] = [];
    if (user?.isLeader && !user?.isAdmin) {
      const gr = await this.pool.query('SELECT id FROM groups WHERE leader_id = $1', [user.id]);
      if (gr.rows.length > 0) {
        groupFilter = 'AND u.group_id = $1';
        params.push(gr.rows[0].id);
      }
    }
    const userFilter = groupFilter ? `AND ch.user_id IN (SELECT id FROM users WHERE group_id = $${params.length})` : '';

    // Daily trend: current month, group by day
    const dailyResult = await this.pool.query(`
      SELECT TO_CHAR(ch.created_at, 'YYYY-MM-DD') AS date,
        COALESCE(SUM(ABS(change_amount)) FILTER (WHERE change_amount < 0 AND credit_type = 'image' ${DREAMINA_DOM_ONLY}), 0) AS image,
        COALESCE(SUM(ABS(change_amount)) FILTER (WHERE change_amount < 0 AND credit_type = 'video' ${DREAMINA_DOM_ONLY}), 0) AS video,
        COALESCE(SUM(ABS(change_amount)) FILTER (WHERE change_amount < 0 ${DREAMINA_DOM_ONLY}), 0) AS total
      FROM credits_history ch
      WHERE ch.created_at >= DATE_TRUNC('month', CURRENT_DATE) ${userFilter}
      GROUP BY TO_CHAR(ch.created_at, 'YYYY-MM-DD') ORDER BY date
    `, groupFilter ? [params[0]] : []);

    // Monthly trend: last 6 months
    const monthlyResult = await this.pool.query(`
      SELECT TO_CHAR(ch.created_at, 'YYYY-MM') AS month,
        COALESCE(SUM(ABS(change_amount)) FILTER (WHERE change_amount < 0 AND credit_type = 'image' ${DREAMINA_DOM_ONLY}), 0) AS image,
        COALESCE(SUM(ABS(change_amount)) FILTER (WHERE change_amount < 0 AND credit_type = 'video' ${DREAMINA_DOM_ONLY}), 0) AS video,
        COALESCE(SUM(ABS(change_amount)) FILTER (WHERE change_amount < 0 ${DREAMINA_DOM_ONLY}), 0) AS total
      FROM credits_history ch
      WHERE ch.created_at >= DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '5 months' ${userFilter}
      GROUP BY TO_CHAR(ch.created_at, 'YYYY-MM') ORDER BY month
    `, groupFilter ? [params[0]] : []);

    return {
      ok: true,
      daily: dailyResult.rows.map(r => ({
        date: r.date,
        image: parseInt(r.image, 10) || 0,
        video: parseInt(r.video, 10) || 0,
        total: parseInt(r.total, 10) || 0,
      })),
      monthly: monthlyResult.rows.map(r => ({
        month: r.month,
        image: parseInt(r.image, 10) || 0,
        video: parseInt(r.video, 10) || 0,
        total: parseInt(r.total, 10) || 0,
      })),
    };
  }
}
