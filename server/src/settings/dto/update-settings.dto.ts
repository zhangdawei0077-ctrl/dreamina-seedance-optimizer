import { IsString, IsIn } from 'class-validator';

export class UpdateSettingsDto {
  @IsString()
  @IsIn(['detection_interval', 'credit_type_dreamina', 'credit_type_libtv', 'credit_type_lovart'])
  key: string;

  @IsString()
  value: string;
}
