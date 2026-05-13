import { Injectable, CanActivate, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import * as jwt from 'jsonwebtoken';

export interface JwtPayload {
  id: number;
  username: string;
  realName: string;
  isAdmin: boolean;
  isLeader: boolean;
  groupId: number | null;
  groupName: string | null;
}

const DEV_USERS: Record<string, any> = {
  admin: { id: 1, username: 'dev', isAdmin: true, isLeader: true, groupId: null, groupName: null },
  leader: { id: 2, username: 'zhangsan', isAdmin: false, isLeader: true, groupId: 1, groupName: '内容创作组' },
};

function getDevUser(request: any) {
  const role = (request.headers['x-dev-role'] || 'admin') as string;
  return DEV_USERS[role] || DEV_USERS.admin;
}

@Injectable()
export class AuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const header = request.headers.authorization;

    if (!header || !header.startsWith('Bearer ')) {
      if (process.env.DEV_MODE === 'true') {
        request.user = getDevUser(request);
        return true;
      }
      throw new UnauthorizedException('未提供认证令牌。');
    }
    try {
      const token = header.slice(7);
      const payload = jwt.verify(token, process.env.JWT_SECRET!) as any;
      request.user = {
        id: payload.id,
        username: payload.username,
        isAdmin: payload.isAdmin || false,
        isLeader: payload.isLeader || false,
        groupId: payload.groupId || null,
        groupName: payload.groupName || null,
      };
      return true;
    } catch {
      if (process.env.DEV_MODE === 'true') {
        request.user = getDevUser(request);
        return true;
      }
      throw new UnauthorizedException('令牌无效或已过期。');
    }
  }
}
