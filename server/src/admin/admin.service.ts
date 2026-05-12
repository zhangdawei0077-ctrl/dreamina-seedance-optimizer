import { Injectable, Inject, NotFoundException, BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { Pool } from 'pg';
import * as bcrypt from 'bcrypt';

const DREAMINA_DOM_ONLY = "AND (platform <> 'dreamina' OR COALESCE(LOWER(source), '') = 'dom')";

@Injectable()
export class AdminService {
  constructor(@Inject('PG_POOL') private pool: Pool) {}

  async getUsers() {
    const result = await this.pool.query(`
      SELECT u.id, u.username, u.real_name, u.is_admin, u.is_leader, u.group_id, u.created_at,
        g.name AS group_name,
        (SELECT gl.name FROM groups gl WHERE gl.leader_id = u.id) AS led_group_name,
        COUNT(p.id) AS prompt_count,
        (SELECT created_at FROM credits_history WHERE user_id = u.id ORDER BY created_at DESC LIMIT 1) AS last_credit_time
      FROM users u LEFT JOIN prompts p ON p.user_id = u.id
      LEFT JOIN groups g ON g.id = u.group_id
      WHERE u.is_deleted = FALSE
      GROUP BY u.id, u.username, u.real_name, u.is_admin, u.is_leader, u.group_id, u.created_at, g.name
      ORDER BY u.created_at DESC
    `);
    const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000);
    const users = result.rows.map(u => ({
      ...u,
      online: u.last_credit_time ? new Date(u.last_credit_time) > tenMinAgo : false,
    }));
    return { ok: true, users };
  }

  async getStats() {
    const userCount = await this.pool.query('SELECT COUNT(*) FROM users');
    const promptCount = await this.pool.query('SELECT COUNT(*) FROM prompts');
    const recentCount = await this.pool.query("SELECT COUNT(*) FROM prompts WHERE created_at > NOW() - INTERVAL '24 hours'");
    const onlineCount = await this.pool.query("SELECT COUNT(DISTINCT user_id) FROM credits_history WHERE created_at > NOW() - INTERVAL '10 minutes'");
    const todayCredits = await this.pool.query(
      `SELECT COALESCE(SUM(ABS(change_amount)), 0) AS val FROM credits_history WHERE created_at >= CURRENT_DATE AND change_amount < 0 ${DREAMINA_DOM_ONLY}`,
    );
    const monthCredits = await this.pool.query(
      `SELECT COALESCE(SUM(ABS(change_amount)), 0) AS val FROM credits_history WHERE created_at >= DATE_TRUNC('month', CURRENT_DATE) AND change_amount < 0 ${DREAMINA_DOM_ONLY}`,
    );
    return {
      ok: true,
      stats: {
        totalUsers: parseInt(userCount.rows[0].count, 10),
        totalPrompts: parseInt(promptCount.rows[0].count, 10),
        recentPrompts24h: parseInt(recentCount.rows[0].count, 10),
        onlineUsers: parseInt(onlineCount.rows[0].count, 10),
        todayCreditsUsed: parseInt(todayCredits.rows[0].val, 10),
        monthCreditsUsed: parseInt(monthCredits.rows[0].val, 10),
      },
    };
  }

  async updateUser(uid: number, username?: string, realName?: string) {
    const userResult = await this.pool.query('SELECT id, is_deleted FROM users WHERE id = $1', [uid]);
    if (userResult.rows.length === 0 || userResult.rows[0].is_deleted) {
      throw new NotFoundException('用户不存在。');
    }

    if (username !== undefined && username !== null) {
      const trimmed = username.trim();
      if (trimmed.length < 3 || trimmed.length > 20) throw new BadRequestException('用户名长度需在 3-20 个字符之间。');
      const existing = await this.pool.query('SELECT id FROM users WHERE username = $1 AND id != $2', [trimmed, uid]);
      if (existing.rows.length > 0) throw new ConflictException('该用户名已被使用。');
      await this.pool.query('UPDATE users SET username = $1 WHERE id = $2', [trimmed, uid]);
    }
    if (realName !== undefined && realName !== null) {
      await this.pool.query('UPDATE users SET real_name = $1 WHERE id = $2', [realName.trim() || null, uid]);
    }

    const updated = await this.pool.query(
      `SELECT u.id, u.username, u.real_name, u.is_admin, u.is_leader, u.group_id,
              g.name AS group_name FROM users u LEFT JOIN groups g ON g.id = u.group_id WHERE u.id = $1`,
      [uid],
    );
    return { ok: true, user: updated.rows[0] };
  }

  async resetPassword(uid: number, password: string, currentUserId: number) {
    if (uid === currentUserId) throw new ForbiddenException('不能通过此接口重置自己的密码。');
    if (!password || password.length < 6) throw new BadRequestException('密码长度至少 6 位。');

    const userResult = await this.pool.query('SELECT id, is_deleted FROM users WHERE id = $1', [uid]);
    if (userResult.rows.length === 0 || userResult.rows[0].is_deleted) throw new NotFoundException('用户不存在。');

    const hash = await bcrypt.hash(password, 10);
    await this.pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, uid]);
    return { ok: true };
  }

  async deleteUser(uid: number, currentUserId: number) {
    if (uid === currentUserId) throw new ForbiddenException('不能删除自己的账号。');

    const userResult = await this.pool.query('SELECT id, is_deleted FROM users WHERE id = $1', [uid]);
    if (userResult.rows.length === 0) throw new NotFoundException('用户不存在。');
    if (userResult.rows[0].is_deleted) throw new NotFoundException('该用户已被删除。');

    await this.pool.query('UPDATE groups SET leader_id = NULL WHERE leader_id = $1', [uid]);
    await this.pool.query('UPDATE users SET is_deleted = TRUE, group_id = NULL, is_leader = FALSE WHERE id = $1', [uid]);
    return { ok: true };
  }

  async updateUserGroup(uid: number, groupId?: number) {
    if (groupId !== null && groupId !== undefined) {
      const groupExists = await this.pool.query('SELECT id FROM groups WHERE id = $1', [groupId]);
      if (groupExists.rows.length === 0) throw new BadRequestException('指定的组不存在。');
    }

    await this.pool.query('UPDATE users SET group_id = $1 WHERE id = $2', [groupId || null, uid]);

    const updated = await this.pool.query(
      `SELECT u.id, u.username, u.real_name, u.is_admin, u.is_leader, u.group_id,
              g.name AS group_name FROM users u LEFT JOIN groups g ON g.id = u.group_id WHERE u.id = $1`,
      [uid],
    );
    return { ok: true, user: updated.rows[0] };
  }

  async updateUserRole(uid: number, isLeader: boolean) {
    if (typeof isLeader !== 'boolean') throw new BadRequestException('isLeader 必须为布尔值。');

    const userResult = await this.pool.query('SELECT id, is_leader, group_id, is_deleted FROM users WHERE id = $1', [uid]);
    if (userResult.rows.length === 0 || userResult.rows[0].is_deleted) throw new NotFoundException('用户不存在。');
    const user = userResult.rows[0];

    if (isLeader && !user.is_leader) {
      if (!user.group_id) throw new BadRequestException('该用户未分配到任何组，请先分配组别。');
      const gid = user.group_id;
      const groupResult = await this.pool.query('SELECT leader_id FROM groups WHERE id = $1', [gid]);
      const oldLeaderId = groupResult.rows[0]?.leader_id;
      if (oldLeaderId && oldLeaderId !== uid) {
        const otherGroups = await this.pool.query('SELECT id FROM groups WHERE leader_id = $1 AND id != $2', [oldLeaderId, gid]);
        if (otherGroups.rows.length === 0) await this.pool.query('UPDATE users SET is_leader = FALSE WHERE id = $1', [oldLeaderId]);
      }
      await this.pool.query('UPDATE users SET is_leader = TRUE WHERE id = $1', [uid]);
      await this.pool.query('UPDATE groups SET leader_id = $1 WHERE id = $2', [uid, gid]);
    } else if (!isLeader && user.is_leader) {
      const otherGroups = await this.pool.query('SELECT id FROM groups WHERE leader_id = $1', [uid]);
      if (otherGroups.rows.length === 0) await this.pool.query('UPDATE users SET is_leader = FALSE WHERE id = $1', [uid]);
      await this.pool.query('UPDATE groups SET leader_id = NULL WHERE leader_id = $1', [uid]);
    }

    const updated = await this.pool.query(
      `SELECT u.id, u.username, u.real_name, u.is_admin, u.is_leader, u.group_id,
              g.name AS group_name FROM users u LEFT JOIN groups g ON g.id = u.group_id WHERE u.id = $1`,
      [uid],
    );
    return { ok: true, user: updated.rows[0] };
  }
}
