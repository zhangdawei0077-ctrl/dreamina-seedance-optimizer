import { IsArray, IsOptional, IsBoolean } from 'class-validator';

export class OptimizeDto {
  @IsArray()
  messages: Array<{ role: string; content: string }>;

  @IsOptional()
  @IsBoolean()
  stream?: boolean;
}
