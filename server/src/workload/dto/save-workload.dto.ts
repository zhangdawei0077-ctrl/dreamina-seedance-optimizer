import { IsString, IsArray, IsInt, IsOptional, ValidateNested, Min } from 'class-validator';
import { Type } from 'class-transformer';

class WorkloadRecordDto {
  @IsInt()
  userId: number;

  @IsInt()
  @Min(0)
  imgCount: number;

  @IsInt()
  @Min(0)
  videoSeconds: number;

  @IsOptional()
  @IsString()
  note?: string;
}

export class SaveWorkloadDto {
  @IsString()
  date: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WorkloadRecordDto)
  records: WorkloadRecordDto[];
}
