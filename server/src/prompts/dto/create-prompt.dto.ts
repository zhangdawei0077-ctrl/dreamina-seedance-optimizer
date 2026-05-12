import { IsString, IsOptional } from 'class-validator';

export class CreatePromptDto {
  @IsOptional()
  @IsString()
  templateId?: string;

  @IsString()
  originalPrompt: string;

  @IsString()
  optimizedPrompt: string;

  @IsOptional()
  @IsString()
  model?: string;
}
