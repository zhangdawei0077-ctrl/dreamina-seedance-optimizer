import { IsNumber, IsOptional, IsString, IsIn } from 'class-validator';

export class ReportCreditsDto {
  @IsNumber()
  credits: number;

  @IsOptional()
  @IsString()
  source?: string;

  @IsOptional()
  @IsString()
  dreamina_account?: string;

  @IsOptional()
  @IsString()
  dreamina_account_name?: string;

  @IsOptional()
  @IsString()
  account_id?: string;

  @IsOptional()
  @IsString()
  @IsIn(['video', 'image'])
  creditType?: string;

  @IsOptional()
  @IsString()
  platform?: string;
}
