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
import { CreateHftrDto } from './dto/create-hftr.dto';
import { HftrFilterDto } from './dto/get-hftr.dto';
import { UploadHftrDto } from './dto/upload-hftr.dto';
import { HFTRService } from './hftr.service';

@Controller('honey-from-the-rock')
export class HFTRController {
  constructor(private readonly hftrService: HFTRService) {}

  @Post()
  async createHftrLesson(@Body() data: CreateHftrDto) {
    return await this.hftrService.createHftrLesson(data);
  }

  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 100 * 1024 * 1024 } }),
  )
  async uploadHftrDocument(
    @UploadedFile() file: Express.Multer.File,
    @Body() options: UploadHftrDto,
  ) {
    return await this.hftrService.uploadHftrDocument(file, options);
  }

  @Get()
  async getHftrLessons(@Query() filter: HftrFilterDto) {
    return await this.hftrService.getHftrLessons(filter);
  }
}
