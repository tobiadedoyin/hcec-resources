import {
  IsArray,
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
import { HftrLanguage, HftrType } from '../../../enum/hftr.enum';

export class CreateHftrDto {
  @IsNotEmpty()
  @IsEnum(HftrType)
  type: HftrType;

  @IsNotEmpty()
  @IsEnum(HftrLanguage)
  language: HftrLanguage;

  @IsNotEmpty()
  @IsString()
  topic: string;

  @IsNotEmpty()
  @IsString()
  lesson: string;

  @IsNotEmpty()
  @IsDateString()
  date: string;

  @IsOptional()
  @IsString()
  objective?: string;

  @IsOptional()
  @IsString()
  memoryVerse?: string;

  @IsOptional()
  @IsString()
  verse?: string;

  @IsOptional()
  @IsString()
  introduction?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  lessonOutline?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  questions?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  lifeApplication?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  focus?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  pointForAction?: string[];
}
