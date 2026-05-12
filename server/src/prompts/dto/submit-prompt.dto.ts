import { IsString, IsOptional, IsArray, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

class PromptImageDto {
  @IsOptional()
  @IsString()
  referenceTag?: string;

  @IsString()
  imageData: string;

  @IsOptional()
  @IsString()
  mimeType?: string;
}

export class SubmitPromptDto {
  @IsOptional()
  @IsString()
  originalPrompt?: string;

  @IsOptional()
  @IsString()
  optimizedPrompt?: string;

  @IsOptional()
  @IsString()
  submittedPrompt?: string;

  @IsOptional()
  @IsString()
  templateId?: string;

  @IsOptional()
  @IsString()
  model?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PromptImageDto)
  images?: PromptImageDto[];
}
