import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { extractDocumentContent } from '../../helper/document-text-extractor';
import { isFutureDate } from './../../helper/future-time-checker';
import { parseDailyHoneyText } from './daily-honey-parser.helper';
import { CreateDailyHoneyDto } from './dto/create-daily-honey.dto';
import { DailyHoneyQuery } from './dto/get-daily-honey-query.dto';
import { UploadDailyHoneyDto } from './dto/upload-daily-honey.dto';
import { DailyHoney, DailyHoneyDocument } from './schema/daily-honey.schema';

@Injectable()
export class DailyHoneyService {
  constructor(
    @InjectModel(DailyHoney.name)
    private readonly dailyHoneyModel: Model<DailyHoneyDocument>,
  ) {}

  async createDailyHoney(data: CreateDailyHoneyDto) {
    const existing = await this.dailyHoneyModel.findOne({
      day: data.day,
      month: data.month,
      year: data.year,
    });

    if (existing) {
      throw new ConflictException(
        'Daily honey lesson already exists for this date',
      );
    }

    const lesson = await this.dailyHoneyModel.create(data);

    return {
      message: 'Lesson created successfully',
      data: lesson,
    };
  }

  async uploadDailyHoneyDocument(
    file: Express.Multer.File,
    options?: UploadDailyHoneyDto,
  ) {
    const extracted = await extractDocumentContent(file);
    const parsedLessons = parseDailyHoneyText(extracted.rawText, {
      month: options?.month,
      year: options?.year,
    });

    if (parsedLessons.length === 0) {
      throw new BadRequestException(
        'No daily honey lessons could be parsed from the uploaded document. Ensure it includes a Month/Year header (e.g. "JULY 2026") or provide month and year fields.',
      );
    }

    const created: DailyHoneyDocument[] = [];
    const updated: DailyHoneyDocument[] = [];
    const skipped: Array<{ day: string; month: string; year: number; topic: string; reason: string }> = [];

    for (const lessonDto of parsedLessons) {
      const existing = await this.dailyHoneyModel.findOne({
        day: lessonDto.day,
        month: lessonDto.month,
        year: lessonDto.year,
      });

      if (existing) {
        if (options?.overwrite) {
          const saved = await this.dailyHoneyModel.findByIdAndUpdate(
            existing._id,
            { $set: lessonDto },
            { new: true },
          );
          if (saved) updated.push(saved);
          continue;
        }

        skipped.push({
          day: lessonDto.day,
          month: lessonDto.month,
          year: lessonDto.year,
          topic: lessonDto.topic,
          reason: 'Lesson already exists for this date',
        });
        continue;
      }

      const saved = await this.dailyHoneyModel.create(lessonDto);
      created.push(saved);
    }

    return {
      message: `Processed ${parsedLessons.length} daily honey lesson(s): ${created.length} created, ${updated.length} updated, ${skipped.length} skipped`,
      data: {
        totalParsed: parsedLessons.length,
        createdCount: created.length,
        updatedCount: updated.length,
        skippedCount: skipped.length,
        created,
        updated,
        skipped,
      },
    };
  }

  async getDailyHoney(query: DailyHoneyQuery) {
    let lesson: DailyHoney;
    const hasQuery = !!query && Object.keys(query).length > 0;

    if (hasQuery) {
      const isDev = process.env.NODE_ENV === 'development';
      const isFuture = !isDev && isFutureDate(query);
      if (isFuture)
        throw new ForbiddenException('Lesson not available at the moment');

      const data = await this.dailyHoneyModel.findOne(query);

      if (!data) throw new NotFoundException('Lesson not found');

      lesson = data;
    } else {
      const date = new Date();

      const data = await this.dailyHoneyModel.findOne({
        day: date.getDate(),
        month: String(date.getMonth() + 1),
        year: date.getFullYear(),
      });

      if (!data) throw new NotFoundException('Lesson not found');

      lesson = data;
    }

    return {
      message: 'lesson retrieved successfully',
      data: lesson,
    };
  }
}
