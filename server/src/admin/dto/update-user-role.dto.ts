import { IsBoolean } from 'class-validator';

export class UpdateUserRoleDto {
  @IsBoolean({ message: 'isLeader 必须为布尔值。' })
  isLeader: boolean;
}
