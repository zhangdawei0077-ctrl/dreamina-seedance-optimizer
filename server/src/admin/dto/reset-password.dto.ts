import { IsString, MinLength } from 'class-validator';

export class ResetPasswordDto {
  @IsString()
  @MinLength(6, { message: '密码长度至少 6 位。' })
  password: string;
}
