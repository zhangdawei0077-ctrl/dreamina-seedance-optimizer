import { IsString, IsOptional, IsInt } from 'class-validator';

export class UpdateGroupDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsInt()
  leaderId?: number;
}
