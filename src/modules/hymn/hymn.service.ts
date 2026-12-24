import { Injectable, NotFoundException, BadRequestException } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { HymnLanguage } from "../../enum/hymn.enum";
import { extractDocumentContent } from "../../helper/document-text-extractor";
import { AddVerseDto } from "./dto/add-verse.dto";
import { CreateHymnDto } from "./dto/create-hymn.dto";
import { HymnSearchQuery } from "./dto/hymn-search-query";
import { UpdateHymnDto } from "./dto/update-hymn.dto";
import { UploadHymnDto } from "./dto/upload-hymn.dto";
import { parseHymnsDocument } from "./hymn-parser.helper";
import { EnglishHymn, EnglishHymnDocument } from "./schema/english-hymn.schema";
import { YorubaHymn, YorubaHymnDocument } from "./schema/yoruba-hymn.schema";

@Injectable()
export class HymnService {
  constructor(
    @InjectModel(YorubaHymn.name)
    private readonly yorubaHymnModel: Model<YorubaHymnDocument>,

    @InjectModel(EnglishHymn.name)
    private readonly englishHymnModel: Model<EnglishHymnDocument>,
  ) {}

  // Create hymn
  async create(createHymnDto: CreateHymnDto) {
    const model =
      createHymnDto.language === HymnLanguage.ENGLISH
        ? this.englishHymnModel
        : this.yorubaHymnModel;

    const hymn = new model(createHymnDto);
    await hymn.save();

    return {
      message: 'Hymn created successfully',
      data: hymn,
    };
  }

  // Upload and parse hymn document (.docx, .pdf, .txt)
  async uploadDocument(
    file: Express.Multer.File,
    dto: UploadHymnDto,
  ) {
    const language = dto.language ?? HymnLanguage.YORUBA;
    const overwrite = Boolean(dto.overwrite);

    const extracted = await extractDocumentContent(file);
    const parsedHymns = parseHymnsDocument(extracted, language);

    if (parsedHymns.length === 0) {
      throw new BadRequestException(
        'Could not parse any hymns from the uploaded document. Please verify the document format.',
      );
    }

    const model: Model<any> =
      language === HymnLanguage.ENGLISH
        ? this.englishHymnModel
        : this.yorubaHymnModel;

    const numbers = parsedHymns.map((h) => h.number);
    const existingDocs = await model
      .find({ number: { $in: numbers } }, { number: 1 })
      .lean();
    const existingSet = new Set<number>(
      existingDocs.map((d: any) => Number(d.number)),
    );

    const bulkOps: any[] = [];
    const createdNumbers: number[] = [];
    const updatedNumbers: number[] = [];
    const skipped: Array<{ number: number; title: string; reason: string }> =
      [];

    for (const hymn of parsedHymns) {
      const exists = existingSet.has(hymn.number);

      if (exists && !overwrite) {
        skipped.push({
          number: hymn.number,
          title: hymn.title,
          reason: `Hymn #${hymn.number} already exists`,
        });
        continue;
      }

      const payload: Record<string, any> = {
        language: hymn.language,
        number: hymn.number,
        title: hymn.title,
        tune: hymn.tune ?? null,
        author: hymn.author ?? null,
        bibleVerse: hymn.bibleVerse ?? null,
        chorus: hymn.chorus ?? null,
        tags: hymn.tags,
        verses: hymn.verses,
      };

      if (exists) {
        bulkOps.push({
          updateOne: {
            filter: { number: hymn.number },
            update: { $set: payload },
          },
        });
        updatedNumbers.push(hymn.number);
      } else {
        bulkOps.push({
          insertOne: {
            document: payload,
          },
        });
        createdNumbers.push(hymn.number);
      }
    }

    if (bulkOps.length > 0) {
      await model.bulkWrite(bulkOps, { ordered: false });
    }

    return {
      message: `Processed ${parsedHymns.length} ${language} hymn(s): ${createdNumbers.length} created, ${updatedNumbers.length} updated, ${skipped.length} skipped`,
      data: {
        language,
        totalParsed: parsedHymns.length,
        createdCount: createdNumbers.length,
        updatedCount: updatedNumbers.length,
        skippedCount: skipped.length,
        createdNumbers,
        updatedNumbers,
        skipped,
        sample: parsedHymns.slice(0, 5),
      },
    };
  }

  // Generic paginated fetch
  private async getHymnsAndTotal(
    model: Model<any>,
    conditions: any,
    page: number,
    limit: number,
  ) {
    const skip = (page - 1) * limit;

    const [hymns, total] = await Promise.all([
      model.find(conditions).lean().skip(skip).limit(limit),
      model.countDocuments(conditions),
    ]);

    return { hymns, total };
  }

  // Search by number or title
  async findByNumberOrTitle(
    page: number = 1,
    limit: number = 20,
    query: HymnSearchQuery,
  ) {
    const { search, language } = query;

    const [primaryModel, fallbackModel, primaryLang, fallbackLang] =
      language === HymnLanguage.ENGLISH
        ? [
            this.englishHymnModel,
            this.yorubaHymnModel,
            HymnLanguage.ENGLISH,
            HymnLanguage.YORUBA,
          ]
        : [
            this.yorubaHymnModel,
            this.englishHymnModel,
            HymnLanguage.YORUBA,
            HymnLanguage.ENGLISH,
          ];

    const conditions: any = {};

    if (search) {
      const input = String(search).trim();
      const num = parseInt(input, 10);
      if (!isNaN(num) && String(num) === input) {
        conditions.number = num;
      } else {
        conditions.title = { $regex: input, $options: 'i' };
      }
    }

    let result = await this.getHymnsAndTotal(
      primaryModel,
      conditions,
      page,
      limit,
    );
    let foundInLang = primaryLang;

    if (result.hymns.length === 0) {
      result = await this.getHymnsAndTotal(fallbackModel, conditions, page, limit);
      if (result.hymns.length > 0) foundInLang = fallbackLang;
    }

    return {
      message:
        result.hymns.length > 0
          ? `Hymns found successfully (Language: ${foundInLang})`
          : `No hymns found for search query.`,
      count: result.hymns.length,
      data: {
        hymns: result.hymns,
        pagination: {
          page,
          limit,
          total: result.total,
          hasMore: page * limit < result.total,
        },
      },
    };
  }

  // Memory-safe findAll with pagination
  async findAll(
    lang: HymnLanguage = HymnLanguage.ENGLISH,
    page: number = 1,
    limit: number = 50,
  ) {
    const model =
      lang === HymnLanguage.ENGLISH
        ? this.englishHymnModel
        : this.yorubaHymnModel;

    const { hymns, total } = await this.getHymnsAndTotal(model, {}, page, limit);

    return {
      message: `${lang} Hymns retrieved successfully`,
      data: hymns,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
      },
    };
  }

  // Get single hymn
  async findOne(id: string, lang: HymnLanguage = HymnLanguage.ENGLISH) {
    const model =
      lang === HymnLanguage.ENGLISH
        ? this.englishHymnModel
        : this.yorubaHymnModel;

    const hymn = await model.findOne({ _id: id, language: lang }).lean();
    if (!hymn) throw new NotFoundException('Hymn not found');

    return {
      message: `${lang} Hymn retrieved successfully`,
      data: hymn,
    };
  }

  // Add verse
  async addVerse(hymnId: string, dto: AddVerseDto, lang: HymnLanguage = HymnLanguage.ENGLISH) {
    const model =
      lang === HymnLanguage.ENGLISH ? this.englishHymnModel : this.yorubaHymnModel;

    const exists = await model.findOne({ _id: hymnId, 'verses.number': dto.number });
    if (exists) throw new BadRequestException('Verse with that number already exists');

    const updated = await model.updateOne({ _id: hymnId }, { $addToSet: { verses: dto } });
    return {
      message: 'New verse added successfully',
      data: updated,
    };
  }

  // Update hymn
  async update(hymnId: string, dto: UpdateHymnDto, lang: HymnLanguage = HymnLanguage.ENGLISH) {
    const model =
      lang === HymnLanguage.ENGLISH ? this.englishHymnModel : this.yorubaHymnModel;

    const hymn = await model.findByIdAndUpdate(hymnId, dto, { new: true });
    if (!hymn) throw new NotFoundException('Hymn not found');

    return {
      message: 'Hymn updated successfully',
      data: hymn,
    };
  }

  // Delete hymn
  async remove(hymnId: string, lang: HymnLanguage = HymnLanguage.ENGLISH) {
    const model =
      lang === HymnLanguage.ENGLISH ? this.englishHymnModel : this.yorubaHymnModel;

    const hymn = await model.findByIdAndDelete(hymnId);
    if (!hymn) throw new NotFoundException('Hymn not found');

    return {
      message: 'Hymn deleted successfully',
      deleted: true,
    };
  }
}
