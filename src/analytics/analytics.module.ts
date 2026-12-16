import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  QuestionItem,
  QuestionItemSchema,
} from '../admin/schemas/question-item.schema';
import { Question, QuestionSchema } from '../admin/schemas/question.schema';
import { User } from '../users/user.entity';
import { ExamSession } from '../exam/exam-session.entity';
import { ExamService } from '../exam/exam.service';
import { QuestionReport } from '../reports/question-report.entity';
import { QuestionReportService } from '../reports/question-report.service';
import { ReviewSchedule } from '../review/review-schedule.entity';
import { ReviewService } from '../review/review.service';
import { AttemptsService } from './attempts.service';
import { QuestionAttempt } from './entities/question-attempt.entity';
import { QuestionEmbedding } from './entities/question-embedding.entity';
import { UserWeaknessComment } from './entities/user-weakness-comment.entity';
import { VisitLog } from './entities/visit-log.entity';
import { WorkbookAttempt } from './entities/workbook-attempt.entity';
import { ItemStatsService } from './item-stats.service';
import { RecommendationsService } from './recommendations.service';
import { StatsService } from './stats.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      User,
      VisitLog,
      WorkbookAttempt,
      QuestionAttempt,
      QuestionEmbedding,
      UserWeaknessComment,
      ExamSession,
      ReviewSchedule,
      QuestionReport,
    ]),
    MongooseModule.forFeature([
      { name: Question.name, schema: QuestionSchema },
      { name: QuestionItem.name, schema: QuestionItemSchema },
    ]),
  ],
  providers: [
    AttemptsService,
    RecommendationsService,
    StatsService,
    ReviewService,
    ExamService,
    QuestionReportService,
    ItemStatsService,
  ],
  exports: [
    AttemptsService,
    RecommendationsService,
    StatsService,
    ReviewService,
    ExamService,
    QuestionReportService,
    ItemStatsService,
  ],
})
export class AnalyticsModule {}
