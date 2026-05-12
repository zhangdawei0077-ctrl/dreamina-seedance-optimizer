import { Injectable, Inject, BadRequestException, NotFoundException, ConflictException } from '@nestjs/common';
import { Pool } from 'pg';

@Injectable()
export class GroupsService {
  constructor(@Inject('PG_POOL') private pool: Pool) {}

  async list() {
    const result = await this.pool.query(`
      SELECT g.id, g.name, g.leader_id, u.real_name AS leader_name, g.created_at,
        (SELECT COUNT(*) FROM users WHERE group_id = g.id) AS member_count
      FROM groups g LEFT JOIN users u ON u.id = g.leader_id
      ORDER BY g.id
    `);
    return { ok: true, groups: result.rows };
  }

  async create(name: string, leaderId?: number) {
    if (!name?.trim()) throw new BadRequestException('组名不能为空。');

    const existing = await this.pool.query('SELECT id FROM groups WHERE name = $1', [name.trim()]);
    if (existing.rows.length > 0) throw new ConflictException('该组名已存在。');

    const result = await this.pool.query(
      'INSERT INTO groups (name, leader_id) VALUES ($1, $2) RETURNING id, name, leader_id, created_at',
      [name.trim(), leaderId || null],
    );
    const group = result.rows[0];

    if (leaderId) {
      await this.pool.query('UPDATE users SET is_leader = TRUE WHERE id = $1', [leaderId]);
      await this.pool.query('UPDATE users SET group_id = $1 WHERE id = $2', [group.id, leaderId]);
    }

    return { ok: true, group };
  }

  async update(gid: number, name?: string, leaderId?: number) {
    const groupResult = await this.pool.query('SELECT id, leader_id, name FROM groups WHERE id = $1', [gid]);
    if (groupResult.rows.length === 0) throw new NotFoundException('组不存在。');
    const current = groupResult.rows[0];

    if (name?.trim()) {
      const dup = await this.pool.query('SELECT id FROM groups WHERE name = $1 AND id != $2', [name.trim(), gid]);
      if (dup.rows.length > 0) throw new ConflictException('该组名已存在。');
      await this.pool.query('UPDATE groups SET name = $1 WHERE id = $2', [name.trim(), gid]);
    }

    if (leaderId !== undefined && leaderId !== current.leader_id) {
      if (leaderId) {
        const otherLed = await this.pool.query('SELECT id FROM groups WHERE leader_id = $1 AND id != $2', [leaderId, gid]);
        if (otherLed.rows.length > 0) {
          await this.pool.query('UPDATE groups SET leader_id = NULL WHERE id = ANY($1)', [otherLed.rows.map(r => r.id)]);
        }
      }
      if (current.leader_id) {
        const otherGroups = await this.pool.query('SELECT id FROM groups WHERE leader_id = $1 AND id != $2', [current.leader_id, gid]);
        if (otherGroups.rows.length === 0) {
          await this.pool.query('UPDATE users SET is_leader = FALSE WHERE id = $1', [current.leader_id]);
        }
      }
      if (leaderId) {
        await this.pool.query('UPDATE users SET is_leader = TRUE, group_id = $1 WHERE id = $2', [gid, leaderId]);
      }
      await this.pool.query('UPDATE groups SET leader_id = $1 WHERE id = $2', [leaderId || null, gid]);
    }

    const updated = await this.pool.query(
      `SELECT g.id, g.name, g.leader_id, u.real_name AS leader_name FROM groups g LEFT JOIN users u ON u.id = g.leader_id WHERE g.id = $1`,
      [gid],
    );
    return { ok: true, group: updated.rows[0] };
  }

  async delete(gid: number) {
    const groupResult = await this.pool.query('SELECT id, leader_id FROM groups WHERE id = $1', [gid]);
    if (groupResult.rows.length === 0) throw new NotFoundException('组不存在。');
    const group = groupResult.rows[0];

    if (group.leader_id) {
      const otherGroups = await this.pool.query('SELECT id FROM groups WHERE leader_id = $1 AND id != $2', [group.leader_id, gid]);
      if (otherGroups.rows.length === 0) {
        await this.pool.query('UPDATE users SET is_leader = FALSE WHERE id = $1', [group.leader_id]);
      }
    }
    await this.pool.query('UPDATE users SET group_id = NULL WHERE group_id = $1', [gid]);
    await this.pool.query('DELETE FROM groups WHERE id = $1', [gid]);
    return { ok: true };
  }
}
