import { IsObject, IsOptional, IsString, IsIn } from 'class-validator';

export class ReclassifyHistoryDto {
  @IsOptional()
  @IsString()
  @IsIn(['video', 'image'])
  dreamina?: string;

  @IsOptional()
  @IsString()
  @IsIn(['video', 'image'])
  libtv?: string;

  @IsOptional()
  @IsString()
  @IsIn(['video', 'image'])
  lovart?: string;
}

export class ReclassifyBodyDto {
  @IsOptional()
  @IsObject()
  mappings?: ReclassifyHistoryDto;
}
