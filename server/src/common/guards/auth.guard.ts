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

@Injectable()
export class AuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const header = request.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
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
      throw new UnauthorizedException('令牌无效或已过期。');
    }
  }
}
