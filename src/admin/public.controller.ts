import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { StatsService } from '../analytics/stats.service';
import { TrackVisitDto } from '../analytics/dto/track-visit.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AdminService } from './admin.service';
import { toPublicAccuracy, toPublicWorkbook } from './public-catalog';

@Controller('public')
export class PublicController {
  constructor(
    private readonly adminService: AdminService,
    private readonly statsService: StatsService,
  ) {}

  @Post('track-visit')
  trackVisit(@Body() dto: TrackVisitDto, @Req() req: Request) {
    const userAgent = req.headers['user-agent'];
    return this.statsService.trackVisit(dto, {
      userAgent: typeof userAgent === 'string' ? userAgent : null,
    });
  }

  @Get('notices')
  getNotices() {
    return this.adminService.getNotices();
  }

  @Get('workbooks')
  async getWorkbooks() {
    const rows = await this.adminService.getPublicQuestions();
    return rows.map((row) => toPublicWorkbook(row));
  }

  @Get('workbooks/accuracy')
  async getWorkbookAccuracy() {
    const rows = await this.statsService.getWorkbookAccuracy();
    return rows.map((row) => toPublicAccuracy(row));
  }

  /** 게시된 문제집의 유형 이름만. 문항 본문은 포함하지 않는다. */
  @Get('question-categories')
  getQuestionCategories() {
    return this.adminService.getPublicQuestionCategories();
  }

  @UseGuards(JwtAuthGuard)
  @Get('questions/by-category')
  getQuestionItemsByCategory(
    @Query('category') category = '',
    @Query('limit') limit?: string,
  ) {
    return this.adminService.getPublicQuestionItemsByCategory(category, limit);
  }

  @UseGuards(JwtAuthGuard)
  @Get('workbooks/:workbookId/items')
  getWorkbookItems(@Param('workbookId') workbookId: string) {
    return this.adminService.getPublicQuestionItems(workbookId);
  }
}
