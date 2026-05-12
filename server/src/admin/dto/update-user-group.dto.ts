import { IsOptional, IsInt } from 'class-validator';

export class UpdateUserGroupDto {
  @IsOptional()
  @IsInt()
  groupId?: number;
}
