import { Controller, Get, Put, Delete, Body, Param, UseGuards, ParseIntPipe } from '@nestjs/common';
import { AuthGuard } from '../common/guards/auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/user.decorator';
import { AdminService } from './admin.service';
import { UpdateUserDto } from './dto/update-user.dto';
import { UpdateUserRoleDto } from './dto/update-user-role.dto';
import { UpdateUserGroupDto } from './dto/update-user-group.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';

@Controller('api/admin')
@UseGuards(AuthGuard, RolesGuard)
@Roles('admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('users')
  getUsers() {
    return this.adminService.getUsers();
  }

  @Get('stats')
  getStats() {
    return this.adminService.getStats();
  }

  @Put('users/:id')
  updateUser(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateUserDto) {
    return this.adminService.updateUser(id, dto.username, dto.realName);
  }

  @Put('users/:id/role')
  updateUserRole(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateUserRoleDto) {
    return this.adminService.updateUserRole(id, dto.isLeader);
  }

  @Put('users/:id/group')
  updateUserGroup(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateUserGroupDto) {
    return this.adminService.updateUserGroup(id, dto.groupId);
  }

  @Put('users/:id/password')
  resetPassword(@Param('id', ParseIntPipe) id: number, @Body() dto: ResetPasswordDto, @CurrentUser('id') currentUserId: number) {
    return this.adminService.resetPassword(id, dto.password, currentUserId);
  }

  @Delete('users/:id')
  deleteUser(@Param('id', ParseIntPipe) id: number, @CurrentUser('id') currentUserId: number) {
    return this.adminService.deleteUser(id, currentUserId);
  }
}
