import {
  ConflictException,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { HftrLanguage, HftrType } from '../../enum/hftr.enum';
import { PdfPageLayout } from '../../helper/document-text-extractor';
import { CreateHftrDto } from './dto/create-hftr.dto';
import { UploadHftrDto } from './dto/upload-hftr.dto';
import { parseHftrDate, parseHftrPdfPages } from './hftr-parser.helper';
import { HFTRController } from './hftr.controller';
import { HFTRService } from './hftr.service';
import { AdultEnglishHFTR } from './schema/adult-english-hftr.schema';
import { AdultFRENCHHFTR } from './schema/adult-french-hftr.schema';
import { AdultYorubaHFTR } from './schema/adult-yoruba-hftr.schema';
import { ChildrenEnglishHFTR } from './schema/children-english-hftr.schema';
import { ChildrenFRENCHHFTR } from './schema/children-french-hftr.schema';
import { ChildrenYorubaHFTR } from './schema/children-yoruba-hftr.schema';

const makeMockModel = () => ({
  create: jest.fn(),
  collection: {
    findOne: jest.fn(),
  },
});

describe('HFTR POST & Upload endpoints', () => {
  let controller: HFTRController;
  let service: HFTRService;
  let adultEngModel: ReturnType<typeof makeMockModel>;
  let childEngModel: ReturnType<typeof makeMockModel>;
  let adultFrenchModel: ReturnType<typeof makeMockModel>;
  let adultYorubaModel: ReturnType<typeof makeMockModel>;
  let childFrenchModel: ReturnType<typeof makeMockModel>;
  let childYorubaModel: ReturnType<typeof makeMockModel>;

  beforeEach(async () => {
    adultEngModel = makeMockModel();
    childEngModel = makeMockModel();
    adultFrenchModel = makeMockModel();
    adultYorubaModel = makeMockModel();
    childFrenchModel = makeMockModel();
    childYorubaModel = makeMockModel();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [HFTRController],
      providers: [
        HFTRService,
        {
          provide: getModelToken(AdultEnglishHFTR.name),
          useValue: adultEngModel,
        },
        {
          provide: getModelToken(ChildrenEnglishHFTR.name),
          useValue: childEngModel,
        },
        {
          provide: getModelToken(AdultFRENCHHFTR.name),
          useValue: adultFrenchModel,
        },
        {
          provide: getModelToken(AdultYorubaHFTR.name),
          useValue: adultYorubaModel,
        },
        {
          provide: getModelToken(ChildrenFRENCHHFTR.name),
          useValue: childFrenchModel,
        },
        {
          provide: getModelToken(ChildrenYorubaHFTR.name),
          useValue: childYorubaModel,
        },
      ],
    }).compile();

    controller = module.get<HFTRController>(HFTRController);
    service = module.get<HFTRService>(HFTRService);
  });

  it('creates an adult English HFTR lesson in the adult English collection', async () => {
    const payload: CreateHftrDto = {
      type: HftrType.ADULT,
      language: HftrLanguage.ENGLISH,
      topic: 'Jacob at Jabbok',
      lesson: 'One',
      date: '2026-07-05',
      objective: 'Understand persistence in prayer',
      memoryVerse: 'Obadiah 1:17',
      verse: 'Genesis 32:22-32',
      introduction: 'Lesson intro',
      lessonOutline: ['A. First outline point'],
      questions: ['What does Jabbok mean?'],
      lifeApplication: ['Seek God earnestly.'],
    };

    const createdDoc = {
      _id: 'hftr-1',
      topic: payload.topic,
      lesson: payload.lesson,
      date: new Date('2026-07-05'),
    };
    adultEngModel.collection.findOne.mockResolvedValue(null);
    adultEngModel.create.mockResolvedValue(createdDoc);

    const result = await controller.createHftrLesson(payload);

    expect(adultEngModel.collection.findOne).toHaveBeenCalledTimes(1);
    expect(adultEngModel.create).toHaveBeenCalledWith({
      topic: payload.topic,
      lesson: payload.lesson,
      date: new Date('2026-07-05'),
      objective: payload.objective,
      memoryVerse: payload.memoryVerse,
      verse: payload.verse,
      introduction: payload.introduction,
      lessonOutline: payload.lessonOutline,
      questions: payload.questions,
      lifeApplication: payload.lifeApplication,
    });
    expect(result).toEqual({
      message: 'Lesson created successfully',
      data: createdDoc,
    });
  });

  it('creates an adult Yoruba HFTR lesson in the adult Yoruba collection', async () => {
    const payload: CreateHftrDto = {
      type: HftrType.ADULT,
      language: HftrLanguage.YORUBA,
      topic: 'AGBÁRA ÌDÚPE',
      lesson: 'Kinni',
      date: '2026-07-05',
    };

    adultYorubaModel.collection.findOne.mockResolvedValue(null);
    adultYorubaModel.create.mockResolvedValue({ _id: 'yrb-1', ...payload });

    const result = await service.createHftrLesson(payload);

    expect(adultYorubaModel.create).toHaveBeenCalledTimes(1);
    expect(result.data._id).toBe('yrb-1');
  });

  it('throws ConflictException if a lesson already exists for the same date', async () => {
    const payload: CreateHftrDto = {
      type: HftrType.ADULT,
      language: HftrLanguage.FRENCH,
      topic: 'Duplicate',
      lesson: 'Deux',
      date: '2026-07-12',
    };

    adultFrenchModel.collection.findOne.mockResolvedValue({ _id: 'existing' });

    await expect(service.createHftrLesson(payload)).rejects.toThrow(
      ConflictException,
    );
    expect(adultFrenchModel.create).not.toHaveBeenCalled();
  });

  it('creates a children Yoruba HFTR lesson in the children Yoruba collection', async () => {
    const payload: CreateHftrDto = {
      type: HftrType.CHILD,
      language: HftrLanguage.YORUBA,
      topic: 'Yoruba Child Lesson',
      lesson: 'Kinni',
      date: '2026-07-05',
    };

    childYorubaModel.collection.findOne.mockResolvedValue(null);
    childYorubaModel.create.mockResolvedValue({ _id: 'cy-1', ...payload });

    const result = await service.createHftrLesson(payload);
    expect(childYorubaModel.create).toHaveBeenCalledTimes(1);
    expect(result.data._id).toBe('cy-1');
  });

  it('throws NotFoundException for an unavailable language/type combination', async () => {
    const payload = {
      type: 'unknown' as HftrType,
      language: HftrLanguage.YORUBA,
      topic: 'Unknown Type Lesson',
      lesson: 'Kinni',
      date: '2026-07-05',
    };

    await expect(service.createHftrLesson(payload)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('treats empty language string as omitted in UploadHftrDto', async () => {
    const pipe = new ValidationPipe({
      transform: true,
      transformOptions: { enableImplicitConversion: true },
      whitelist: true,
      forbidNonWhitelisted: true,
    });

    const transformed = await pipe.transform(
      { type: 'children', language: '' },
      { type: 'body', metatype: UploadHftrDto },
    );
    expect(transformed.type).toBe(HftrType.CHILD);
    expect(transformed.language).toBeUndefined();
  });

  it('parses English, French, and Yoruba ordinal dates to UTC Dates', () => {
    expect(parseHftrDate('5TH JULY, 2026')?.toISOString()).toBe(
      '2026-07-05T00:00:00.000Z',
    );
    expect(parseHftrDate('5TH JUIL., 2026')?.toISOString()).toBe(
      '2026-07-05T00:00:00.000Z',
    );
    expect(parseHftrDate('2ND AOÛT, 2026')?.toISOString()).toBe(
      '2026-08-02T00:00:00.000Z',
    );
    expect(parseHftrDate('6TH DÉC., 2026')?.toISOString()).toBe(
      '2026-12-06T00:00:00.000Z',
    );
  });

  it('parses 2-column HFTR PDF pages for French and Yoruba lessons and skips front matter', () => {
    const pages: PdfPageLayout[] = [
      // Cover / Foreword page (should be skipped)
      {
        pageNumber: 1,
        width: 600,
        height: 800,
        items: [
          { str: 'AVANT-PROPOS', x: 250, y: 60, width: 100, height: 14 },
          { str: 'Introductory foreword text here for readers.', x: 50, y: 120, width: 200, height: 11 },
        ],
      },
      // French Lesson 1 Page 1
      {
        pageNumber: 2,
        width: 600,
        height: 800,
        items: [
          { str: 'LA PUISSANCE DE LA GRATITUDE', x: 60, y: 80, width: 200, height: 16 },
          { str: 'LEÇON UN.', x: 380, y: 75, width: 80, height: 12 },
          { str: '5TH JUIL., 2026', x: 380, y: 95, width: 90, height: 11 },
          { str: 'Objectif:', x: 120, y: 160, width: 60, height: 12 },
          { str: 'Aider le peuple de Dieu à rendre grâces.', x: 50, y: 185, width: 220, height: 11 },
          { str: 'Verset À Mémoriser', x: 360, y: 160, width: 120, height: 12 },
          { str: '« Rendez grâces en toutes choses. » — 1 Thessaloniciens 5:18', x: 310, y: 185, width: 240, height: 11 },
          { str: 'Texte : Psaume 9:1-10 ; 1 Thessaloniciens 5:18', x: 60, y: 260, width: 450, height: 11 },
          // Left column
          { str: 'Introduction', x: 50, y: 300, width: 80, height: 12 },
          { str: 'La gratitude est une force spirituelle.', x: 50, y: 320, width: 220, height: 11 },
          // Right column
          { str: 'Plan de la leçon', x: 310, y: 300, width: 100, height: 12 },
          { str: 'A. La puissance de la gratitude - Job 1:13-22', x: 310, y: 320, width: 220, height: 11 },
          { str: 'Job adora Dieu au milieu de sa souffrance.', x: 310, y: 340, width: 220, height: 11 },
          // Footer
          { str: 'Miel de la Roche', x: 120, y: 740, width: 100, height: 11 },
          { str: '4', x: 490, y: 740, width: 10, height: 11 },
        ],
      },
      // French Lesson 1 Page 2
      {
        pageNumber: 3,
        width: 600,
        height: 800,
        items: [
          { str: 'B. Paul et Silas - Actes 16:16-25', x: 50, y: 80, width: 200, height: 11 },
          { str: 'Ils prièrent et chantèrent les louanges de Dieu.', x: 50, y: 100, width: 220, height: 11 },
          { str: 'Questions', x: 310, y: 80, width: 70, height: 12 },
          { str: '1. Quelle fut l’attitude de Job ?', x: 310, y: 100, width: 200, height: 11 },
          { str: '2. Comment Dieu est-Il intervenu ?', x: 310, y: 120, width: 200, height: 11 },
          { str: 'Application à la vie', x: 310, y: 180, width: 120, height: 12 },
          { str: '1. Louer Dieu en tout temps.', x: 310, y: 200, width: 200, height: 11 },
          { str: '2. La gratitude ouvre la voie à la victoire.', x: 310, y: 220, width: 220, height: 11 },
        ],
      },
    ];

    const lessons = parseHftrPdfPages(pages, HftrType.ADULT);
    expect(lessons).toHaveLength(1);
    expect(lessons[0]).toMatchObject({
      language: HftrLanguage.FRENCH,
      type: HftrType.ADULT,
      topic: 'LA PUISSANCE DE LA GRATITUDE',
      lesson: 'UN',
      objective: 'Aider le peuple de Dieu à rendre grâces.',
      memoryVerse: '« Rendez grâces en toutes choses. » — 1 Thessaloniciens 5:18',
      verse: 'Psaume 9:1-10 ; 1 Thessaloniciens 5:18',
      introduction: 'La gratitude est une force spirituelle.',
      questions: [
        'Quelle fut l’attitude de Job ?',
        'Comment Dieu est-Il intervenu ?',
      ],
      lifeApplication: [
        'Louer Dieu en tout temps.',
        'La gratitude ouvre la voie à la victoire.',
      ],
    });
    expect(lessons[0].date.toISOString()).toBe('2026-07-05T00:00:00.000Z');
    expect(lessons[0].lessonOutline).toHaveLength(2);
  });

  it('validates CreateHftrDto with global ValidationPipe settings', async () => {
    const pipe = new ValidationPipe({
      transform: true,
      transformOptions: { enableImplicitConversion: true },
      whitelist: true,
      forbidNonWhitelisted: true,
    });

    const valid = await pipe.transform(
      {
        type: 'adult',
        language: 'english',
        topic: 'Test Topic',
        lesson: 'One',
        date: '2026-07-05',
        lessonOutline: ['A. Point one'],
        questions: ['Q1'],
        lifeApplication: ['Apply it'],
      },
      { type: 'body', metatype: CreateHftrDto },
    );
    expect(valid).toBeInstanceOf(CreateHftrDto);
  });
});
