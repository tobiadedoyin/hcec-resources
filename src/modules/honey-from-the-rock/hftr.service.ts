/*
https://docs.nestjs.com/providers#services
*/

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { HftrLanguage, HftrType } from '../../enum/hftr.enum';
import { extractDocumentContent } from '../../helper/document-text-extractor';
import { CreateHftrDto } from './dto/create-hftr.dto';
import { HftrFilterDto } from './dto/get-hftr.dto';
import { UploadHftrDto } from './dto/upload-hftr.dto';
import { YorubaMapper } from './english-yoruba-number.helper';
import { parseHftrDocument } from './hftr-parser.helper';
import {
  AdultEnglishHFTR,
  AdultEnglishHFTRDocument,
} from './schema/adult-english-hftr.schema';
import {
  AdultFRENCHHFTR,
  AdultFRENCHHFTRDocument,
} from './schema/adult-french-hftr.schema';
import {
  AdultYorubaHFTR,
  AdultYorubaHFTRDocument,
} from './schema/adult-yoruba-hftr.schema';
import {
  ChildrenEnglishHFTR,
  ChildrenEnglishHFTRDocument,
} from './schema/children-english-hftr.schema';
import {
  ChildrenFRENCHHFTR,
  ChildrenFRENCHHFTRDocument,
} from './schema/children-french-hftr.schema';
import {
  ChildrenYorubaHFTR,
  ChildrenYorubaHFTRDocument,
} from './schema/children-yoruba-hftr.schema';

@Injectable()
export class HFTRService {
  constructor(
    @InjectModel(ChildrenEnglishHFTR.name)
    private readonly childEngHftrModel: Model<ChildrenEnglishHFTRDocument>,

    @InjectModel(AdultEnglishHFTR.name)
    private readonly adultEngHftrModel: Model<AdultEnglishHFTRDocument>,

    @InjectModel(AdultFRENCHHFTR.name)
    private readonly adultFrenchHftrModel: Model<AdultFRENCHHFTRDocument>,

    @InjectModel(AdultYorubaHFTR.name)
    private readonly adultYorubaHftrModel: Model<AdultYorubaHFTRDocument>,

    @InjectModel(ChildrenFRENCHHFTR.name)
    private readonly childFrenchHftrModel: Model<ChildrenFRENCHHFTRDocument>,

    @InjectModel(ChildrenYorubaHFTR.name)
    private readonly childYorubaHftrModel: Model<ChildrenYorubaHFTRDocument>,
  ) {}

  private getModel(language: HftrLanguage, type: string): Model<any> {
    const modelMap = {
      [HftrLanguage.ENGLISH]: {
        [HftrType.ADULT]: this.adultEngHftrModel,
        [HftrType.CHILD]: this.childEngHftrModel,
      },
      [HftrLanguage.FRENCH]: {
        [HftrType.ADULT]: this.adultFrenchHftrModel,
        [HftrType.CHILD]: this.childFrenchHftrModel,
      },
      [HftrLanguage.YORUBA]: {
        [HftrType.ADULT]: this.adultYorubaHftrModel,
        [HftrType.CHILD]: this.childYorubaHftrModel,
      },
    };

    const model: Model<any> = modelMap?.[language]?.[type];

    if (!model) {
      throw new NotFoundException(
        'Requested language/type combination is not available',
      );
    }

    return model;
  }

  private buildDateRangeCondition(dateInput: string) {
    // Create UTC start and end of day based on the provided date string (e.g. "2026-07-05")
    // Extract just the date part in case it includes time
    const dateStr = dateInput.split('T')[0];
    const startStr = `${dateStr}T00:00:00.000Z`;
    const endStr = `${dateStr}T23:59:59.999Z`;

    return [
      { date: { $gte: startStr, $lte: endStr } },
      { date: { $gte: new Date(startStr), $lte: new Date(endStr) } },
    ];
  }

  async createHftrLesson(dto: CreateHftrDto) {
    const { type, language, date, ...lessonData } = dto;
    const model = this.getModel(language, type);

    const existing = await model.collection.findOne({
      $or: this.buildDateRangeCondition(date),
    });

    if (existing) {
      throw new ConflictException(
        'Honey from the rock lesson already exists for this date',
      );
    }

    const lesson = await model.create({
      ...lessonData,
      date: new Date(date),
    });

    return {
      message: 'Lesson created successfully',
      data: lesson,
    };
  }

  async uploadHftrDocument(file: Express.Multer.File, options: UploadHftrDto) {
    const extracted = await extractDocumentContent(file);
    const parsedAll = parseHftrDocument(
      extracted,
      options.type,
      options.language,
    );

    const parsedLessons = options.language
      ? parsedAll.filter((l) => l.language === options.language)
      : parsedAll;

    if (parsedLessons.length === 0) {
      throw new BadRequestException(
        'No Honey from the Rock lessons could be parsed from the uploaded document.',
      );
    }

    const created: any[] = [];
    const updated: any[] = [];
    const skipped: Array<{
      language: HftrLanguage;
      type: HftrType;
      lesson: string;
      date: string;
      topic: string;
      reason: string;
    }> = [];
    const byLanguage: Record<
      string,
      { created: number; updated: number; skipped: number }
    > = {};

    for (const parsed of parsedLessons) {
      const { type, language, date, ...lessonData } = parsed;
      const model = this.getModel(language, type);
      const dateIso = date.toISOString();

      if (!byLanguage[language]) {
        byLanguage[language] = { created: 0, updated: 0, skipped: 0 };
      }

      const existing = await model.collection.findOne({
        $or: this.buildDateRangeCondition(dateIso),
      });

      if (existing) {
        if (options.overwrite) {
          const saved = await model.findByIdAndUpdate(
            existing._id,
            { $set: { ...lessonData, date } },
            { new: true },
          );
          updated.push(saved);
          byLanguage[language].updated += 1;
          continue;
        }

        skipped.push({
          language,
          type,
          lesson: parsed.lesson,
          date: dateIso.split('T')[0],
          topic: parsed.topic,
          reason: 'Lesson already exists for this date',
        });
        byLanguage[language].skipped += 1;
        continue;
      }

      const saved = await model.create({
        ...lessonData,
        date,
      });
      created.push(saved);
      byLanguage[language].created += 1;
    }

    return {
      message: `Processed ${parsedLessons.length} lesson(s): ${created.length} created, ${updated.length} updated, ${skipped.length} skipped`,
      data: {
        totalParsed: parsedLessons.length,
        createdCount: created.length,
        updatedCount: updated.length,
        skippedCount: skipped.length,
        byLanguage,
        created,
        updated,
        skipped,
      },
    };
  }

  async getHftrLessons(filter: HftrFilterDto) {
    const model = this.getModel(filter.language, filter.type);

    let query: any = {};

    if (filter.lesson) {
      let lessonNumebr = filter.lesson;
      if (filter.language === HftrLanguage.YORUBA) {
        lessonNumebr = YorubaMapper[filter.lesson.toUpperCase()] || filter.lesson;
      }
      query.lesson = { $regex: `^${lessonNumebr}`, $options: 'i' };
    }

    if (filter.date) {
      query.$or = this.buildDateRangeCondition(filter.date);
    }

    if (!filter.lesson && !filter.date) {
      throw new NotFoundException('Please provide a lesson or a date');
    }

    console.log('HFTR Service query:', JSON.stringify(query));
    // Use .collection.findOne to bypass Mongoose schema casting
    // so queries match both legacy ISO-string dates and BSON Date documents.
    const lesson = await model.collection.findOne(query);

    if (!lesson) {
      throw new NotFoundException('Lesson not found');
    }

    return {
      message: 'lesson retrieved successfully',
      data: lesson,
    };
  }
}
// to fix yoruba matching issue we get all yoruba doc for adult - ask ai to extract all lessons into an object<[string]:[string]> then we use that to map normal one or two to yoruba
