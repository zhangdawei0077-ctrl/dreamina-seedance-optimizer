import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY, Role } from '../decorators/roles.decorator';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredRoles) return true;

    const { user } = context.switchToHttp().getRequest();
    if (!user) throw new ForbiddenException('需要登录。');

    const hasRole = requiredRoles.some((role) => {
      if (role === 'admin') return user.isAdmin;
      if (role === 'leader') return user.isAdmin || user.isLeader;
      return false;
    });

    if (!hasRole) {
      throw new ForbiddenException('需要管理员或组长权限。');
    }
    return true;
  }
}
