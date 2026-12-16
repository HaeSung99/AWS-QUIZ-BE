import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { StatsService } from '../analytics/stats.service';
import { TrackVisitDto } from '../analytics/dto/track-visit.dto';
import { GradeQuizDto } from '../quiz/answer.dto';
import { AdminService } from './admin.service';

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
  getWorkbooks() {
    return this.adminService.getPublicQuestions();
  }

  @Get('workbooks/accuracy')
  getWorkbookAccuracy() {
    return this.statsService.getWorkbookAccuracy();
  }

  @Get('questions/by-category')
  getQuestionItemsByCategory(
    @Query('category') category = '',
    @Query('limit') limit?: string,
  ) {
    return this.adminService.getPublicQuestionItemsByCategory(category, limit);
  }

  @Get('workbooks/:workbookId/items')
  getWorkbookItems(@Param('workbookId') workbookId: string) {
    return this.adminService.getPublicQuestionItems(workbookId);
  }

  /** 저장하지 않는 채점. questionId는 문항 Mongo _id. */
  @Post('quiz/grade')
  gradeQuiz(@Body() dto: GradeQuizDto) {
    return this.adminService.gradeQuiz(dto.answers);
  }
}
