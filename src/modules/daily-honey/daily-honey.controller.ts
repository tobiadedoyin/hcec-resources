import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { DailyHoneyService } from './daily-honey.service';
import { CreateDailyHoneyDto } from './dto/create-daily-honey.dto';
import { DailyHoneyQuery } from './dto/get-daily-honey-query.dto';
import { UploadDailyHoneyDto } from './dto/upload-daily-honey.dto';

@Controller()
export class DailyHoneyController {
  constructor(private readonly dailyHoneyService: DailyHoneyService) {}

  @Post('/daily-honey')
  async createDailyHoney(@Body() data: CreateDailyHoneyDto) {
    return await this.dailyHoneyService.createDailyHoney(data);
  }

  @Post('/daily-honey/upload')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 100 * 1024 * 1024 } }),
  )
  async uploadDailyHoneyDocument(
    @UploadedFile() file: Express.Multer.File,
    @Body() options?: UploadDailyHoneyDto,
  ) {
    return await this.dailyHoneyService.uploadDailyHoneyDocument(file, options);
  }

  @Get('/daily-honey')
  async getDailyHoney(@Query() data?: DailyHoneyQuery) {
    return await this.dailyHoneyService.getDailyHoney(data);
  }
}
