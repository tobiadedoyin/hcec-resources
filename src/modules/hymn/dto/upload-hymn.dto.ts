import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsOptional } from 'class-validator';
import { HymnLanguage } from '../../../enum/hymn.enum';

const emptyToUndefined = ({ value }: { value: unknown }) => {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string' && value.trim() === '') return undefined;
  return typeof value === 'string' ? value.trim().toLowerCase() : value;
};

const toOptionalBoolean = ({ value }: { value: unknown }) => {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
  }
  return value;
};

export class UploadHymnDto {
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsEnum(HymnLanguage)
  language?: HymnLanguage;

  @IsOptional()
  @Transform(toOptionalBoolean)
  @IsBoolean()
  overwrite?: boolean;
}
