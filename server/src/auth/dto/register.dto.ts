import { IsString, MinLength, MaxLength, IsOptional, IsInt } from 'class-validator';

export class RegisterDto {
  @IsString()
  @MinLength(3, { message: '用户名长度需在 3-20 个字符之间。' })
  @MaxLength(20, { message: '用户名长度需在 3-20 个字符之间。' })
  username: string;

  @IsString()
  @MinLength(6, { message: '密码长度至少 6 位。' })
  password: string;

  @IsOptional()
  @IsString()
  realName?: string;

  @IsOptional()
  @IsInt()
  groupId?: number;
}
