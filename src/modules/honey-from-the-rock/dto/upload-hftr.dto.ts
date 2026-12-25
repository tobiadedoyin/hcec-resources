import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsNotEmpty, IsOptional } from 'class-validator';
import { HftrLanguage, HftrType } from '../../../enum/hftr.enum';

export class UploadHftrDto {
  @IsNotEmpty()
  @IsEnum(HftrType)
  type: HftrType;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() === '' ? undefined : value,
  )
  @IsEnum(HftrLanguage)
  language?: HftrLanguage;

  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return false;
    if (typeof value === 'boolean') return value;
    return String(value).toLowerCase() === 'true';
  })
  @IsBoolean()
  overwrite?: boolean;
}
