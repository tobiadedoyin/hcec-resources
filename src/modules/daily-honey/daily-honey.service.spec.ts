import {
  ConflictException,
  ForbiddenException,
  ValidationPipe,
} from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { Month } from '../../enum/daily-honey.enum';
import { parseDailyHoneyText } from './daily-honey-parser.helper';
import { DailyHoneyController } from './daily-honey.controller';
import { DailyHoneyService } from './daily-honey.service';
import { CreateDailyHoneyDto } from './dto/create-daily-honey.dto';
import { DailyHoney } from './schema/daily-honey.schema';

describe('DailyHoney POST & Upload endpoints', () => {
  let controller: DailyHoneyController;
  let service: DailyHoneyService;
  let mockModel: { findOne: jest.Mock; create: jest.Mock };

  beforeEach(async () => {
    mockModel = {
      findOne: jest.fn(),
      create: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [DailyHoneyController],
      providers: [
        DailyHoneyService,
        {
          provide: getModelToken(DailyHoney.name),
          useValue: mockModel,
        },
      ],
    }).compile();

    controller = module.get<DailyHoneyController>(DailyHoneyController);
    service = module.get<DailyHoneyService>(DailyHoneyService);
  });

  it('creates a daily honey lesson when none exists for that date', async () => {
    const payload: CreateDailyHoneyDto = {
      day: '15',
      month: Month.January,
      year: 2026,
      topic: 'Walking in Faith',
      scriptureInFocus: 'Hebrews 11:1',
      learnByHeart: 'Now faith is the substance of things hoped for.',
      body: 'Devotional body text.',
      challenge: 'Trust God today.',
      prayer: 'Lord, increase my faith.',
    };

    const createdDoc = { _id: 'abc123', ...payload };
    mockModel.findOne.mockResolvedValue(null);
    mockModel.create.mockResolvedValue(createdDoc);

    const result = await controller.createDailyHoney(payload);

    expect(mockModel.findOne).toHaveBeenCalledWith({
      day: '15',
      month: Month.January,
      year: 2026,
    });
    expect(mockModel.create).toHaveBeenCalledWith(payload);
    expect(result).toEqual({
      message: 'Lesson created successfully',
      data: createdDoc,
    });
  });

  it('throws ConflictException when a daily honey lesson already exists for that date', async () => {
    const payload: CreateDailyHoneyDto = {
      day: '15',
      month: Month.January,
      year: 2026,
      topic: 'Duplicate Lesson',
    };

    mockModel.findOne.mockResolvedValue({ _id: 'existing' });

    await expect(service.createDailyHoney(payload)).rejects.toThrow(
      ConflictException,
    );
    expect(mockModel.create).not.toHaveBeenCalled();
  });

  it('parses Daily Honey text with DAY/LESSON headers, typos, and multi-line topics', () => {
    const sample = `
JULY 2026

DAY 4; AMEN – END WITH GOD

Scripture in Focus:: Philippians 1:6; Ecclesiastes 7:8.

Learn by Heart: "Being confident of this very thing..." Philippians 1:6.

To say "Amen" is also allowing God to have the final say.

God's ending is always better than our own conclusions.

Challenge: Release one unresolved matter to God today.
Prayer: Lord, I surrender the end of every matter to You.

AUGUST 2026

LESSON 1: MAJOR FACTORS THAT ARE VERY IMPORTANT IN LIFE
(WHAT YOU KNOW)

Scripture in Focus: Hosea 4:6; 1 Corinthians 8:1,2.

Learn by heart: "And ye shall know the truth..." John 8:32.

The challenge is: we don't pray. Only God's word is true.

Challenge: If you are ignorant of what is right, you easily become a victim.

Prayer: O LORD! Open my eyes to the truth.

LESSON19: THE BENEFITS OF DIVINE GUIDANCE (Part Two)

Scripture in Focus: Psalm 23:1-6.

Learn by Heart: "I will instruct thee..." Psalm 32:8.

Divine guidance is the key to distinction.

Challenge: You can't hear from God and run into trouble.

Prayer: Father, I ask for Your direction.
`;

    const lessons = parseDailyHoneyText(sample);
    expect(lessons).toHaveLength(3);

    expect(lessons[0]).toMatchObject({
      day: '4',
      month: Month.July,
      year: 2026,
      topic: 'AMEN – END WITH GOD',
      scriptureInFocus: 'Philippians 1:6; Ecclesiastes 7:8.',
      learnByHeart: '"Being confident of this very thing..." Philippians 1:6.',
      body: 'To say "Amen" is also allowing God to have the final say.\n\nGod\'s ending is always better than our own conclusions.',
      challenge: 'Release one unresolved matter to God today.',
      prayer: 'Lord, I surrender the end of every matter to You.',
    });

    expect(lessons[1]).toMatchObject({
      day: '1',
      month: Month.August,
      year: 2026,
      topic: 'MAJOR FACTORS THAT ARE VERY IMPORTANT IN LIFE (WHAT YOU KNOW)',
      body: "The challenge is: we don't pray. Only God's word is true.",
    });

    expect(lessons[2]).toMatchObject({
      day: '19',
      month: Month.August,
      year: 2026,
      topic: 'THE BENEFITS OF DIVINE GUIDANCE (Part Two)',
    });
  });

  it('uploads a Daily Honey document, skipping existing dates and saving new ones', async () => {
    const content = `
SEPTEMBER 2026

DAY 1: THE WONDER OF SILENCE

Scripture in Focus: Ezekiel 1:1–14.

Learn by Heart: "Now it came to pass..." Ezekiel 1:1.

Ezekiel was among the captives by the river Chebar.

Challenge: Set aside a few minutes today.

Prayer: O Lord, teach me the discipline of holy silence.

DAY 2: REVELATION OF GOD'S GLORY

Scripture in Focus: Ezekiel 1:15–28.

Learn by Heart: "This was the appearance..." Ezekiel 1:28.

In Ezekiel 1:15–28, the Prophet describes wheels within wheels.

Challenge: Lift your eyes beyond your circumstances.

Prayer: Lord God Almighty, reveal Your glory to me.
`;

    const file = {
      originalname: 'september-2026.txt',
      mimetype: 'text/plain',
      buffer: Buffer.from(content, 'utf8'),
    } as Express.Multer.File;

    mockModel.findOne
      .mockResolvedValueOnce({ _id: 'existing-day-1' })
      .mockResolvedValueOnce(null);
    mockModel.create.mockImplementation(async (doc) => ({ _id: 'new-2', ...doc }));

    const result = await controller.uploadDailyHoneyDocument(file, {});

    expect(result.data.totalParsed).toBe(2);
    expect(result.data.createdCount).toBe(1);
    expect(result.data.skippedCount).toBe(1);
    expect(mockModel.create).toHaveBeenCalledTimes(1);
    expect(mockModel.create).toHaveBeenCalledWith(
      expect.objectContaining({
        day: '2',
        month: Month.September,
        year: 2026,
        topic: "REVELATION OF GOD'S GLORY",
      }),
    );
  });

  it('validates CreateDailyHoneyDto with the global ValidationPipe settings', async () => {
    const pipe = new ValidationPipe({
      transform: true,
      transformOptions: { enableImplicitConversion: true },
      whitelist: true,
      forbidNonWhitelisted: true,
    });

    const valid = await pipe.transform(
      {
        day: '1',
        month: 'January',
        year: 2026,
        topic: 'New Beginnings',
      },
      { type: 'body', metatype: CreateDailyHoneyDto },
    );
    expect(valid).toBeInstanceOf(CreateDailyHoneyDto);
    expect(valid.year).toBe(2026);

    await expect(
      pipe.transform(
        {
          day: '1',
          month: 'NotAMonth',
          year: 2026,
          topic: 'Bad Month',
        },
        { type: 'body', metatype: CreateDailyHoneyDto },
      ),
    ).rejects.toThrow();
  });

  describe('getDailyHoney future-date restriction', () => {
    const originalNodeEnv = process.env.NODE_ENV;

    afterEach(() => {
      process.env.NODE_ENV = originalNodeEnv;
    });

    it('allows fetching future lessons when NODE_ENV is development', async () => {
      process.env.NODE_ENV = 'development';
      const futureLesson = {
        _id: 'future-1',
        day: '15',
        month: Month.January,
        year: 2099,
        topic: 'Future Lesson',
      };
      mockModel.findOne.mockResolvedValue(futureLesson);

      const result = await service.getDailyHoney({
        day: '15',
        month: Month.January,
        year: 2099,
      });

      expect(result.data).toEqual(futureLesson);
    });

    it('blocks fetching future lessons when NODE_ENV is production', async () => {
      process.env.NODE_ENV = 'production';

      await expect(
        service.getDailyHoney({
          day: '15',
          month: Month.January,
          year: 2099,
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(mockModel.findOne).not.toHaveBeenCalled();
    });
  });
});
