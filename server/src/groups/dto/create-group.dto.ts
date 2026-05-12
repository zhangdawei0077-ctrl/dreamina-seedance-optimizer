import { IsString, IsOptional, IsInt } from 'class-validator';

export class CreateGroupDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsInt()
  leaderId?: number;
}
