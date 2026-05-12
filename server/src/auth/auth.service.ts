import { Injectable, Inject, UnauthorizedException, ConflictException, BadRequestException } from '@nestjs/common';
import { Pool } from 'pg';
import * as bcrypt from 'bcrypt';
import * as jwt from 'jsonwebtoken';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';

@Injectable()
export class AuthService {
  constructor(@Inject('PG_POOL') private pool: Pool) {}

  async login(dto: LoginDto) {
    const { username, password } = dto;
    const result = await this.pool.query(
      `SELECT u.id, u.username, u.real_name, u.password_hash, u.is_admin, u.is_leader, u.group_id,
              g.name AS group_name
       FROM users u LEFT JOIN groups g ON g.id = u.group_id
       WHERE u.username = $1 AND u.is_deleted = FALSE`,
      [username],
    );
    if (result.rows.length === 0) {
      throw new UnauthorizedException('用户名或密码错误。');
    }

    const user = result.rows[0];
    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      throw new UnauthorizedException('用户名或密码错误。');
    }

    const payload = {
      id: user.id,
      username: user.username,
      realName: user.real_name || '',
      isAdmin: user.is_admin,
      isLeader: user.is_leader || false,
      groupId: user.group_id || null,
      groupName: user.group_name || null,
    };

    const token = jwt.sign(payload, process.env.JWT_SECRET!, { expiresIn: '7d' });

    return {
      ok: true,
      token,
      user: {
        id: user.id,
        username: user.username,
        realName: user.real_name || '',
        isAdmin: user.is_admin,
        isLeader: user.is_leader || false,
        groupId: user.group_id || null,
        groupName: user.group_name || null,
      },
    };
  }

  async me(userId: number) {
    const result = await this.pool.query(
      `SELECT u.id, u.username, u.real_name, u.is_admin, u.is_leader, u.group_id,
              g.name AS group_name
       FROM users u LEFT JOIN groups g ON g.id = u.group_id
       WHERE u.id = $1`,
      [userId],
    );
    if (result.rows.length === 0) {
      throw new UnauthorizedException('用户不存在。');
    }
    const user = result.rows[0];
    return {
      ok: true,
      user: {
        id: user.id,
        username: user.username,
        realName: user.real_name || '',
        isAdmin: user.is_admin,
        isLeader: user.is_leader || false,
        groupId: user.group_id || null,
        groupName: user.group_name || null,
      },
    };
  }

  async register(dto: RegisterDto) {
    const { username, password, realName, groupId } = dto;

    const existing = await this.pool.query('SELECT id FROM users WHERE username = $1', [username]);
    if (existing.rows.length > 0) {
      throw new ConflictException('用户名已被注册。');
    }

    if (groupId) {
      const groupExists = await this.pool.query('SELECT id FROM groups WHERE id = $1', [groupId]);
      if (groupExists.rows.length === 0) {
        throw new BadRequestException('指定的组不存在。');
      }
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const result = await this.pool.query(
      'INSERT INTO users (username, password_hash, real_name, group_id) VALUES ($1, $2, $3, $4) RETURNING id, username, real_name, group_id, created_at',
      [username, passwordHash, realName || null, groupId || null],
    );

    return { ok: true, user: result.rows[0] };
  }
}
