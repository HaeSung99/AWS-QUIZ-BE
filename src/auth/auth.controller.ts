import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { AttemptsService } from '../analytics/attempts.service';
import { parseStudyMonth } from '../analytics/study-calendar';
import { RecommendationsService } from '../analytics/recommendations.service';
import { ExamService } from '../exam/exam.service';
import { StartExamDto } from '../exam/start-exam.dto';
import { parseLimit } from '../parse-limit';
import { GradeQuizDto } from '../quiz/answer.dto';
import { CreateQuestionReportDto } from '../reports/create-question-report.dto';
import { QuestionReportService } from '../reports/question-report.service';
import { ReviewService } from '../review/review.service';
import { extractClientIp } from './client-ip.util';
import { AuthService } from './auth.service';
import { ChangePasswordDto } from './dto/change-password.dto';
import { LoginDto } from './dto/login.dto';
import { RecordWorkbookAttemptDto } from './dto/record-workbook-attempt.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { SendEmailCodeDto } from './dto/send-email-code.dto';
import { SignupDto } from './dto/signup.dto';
import { UpdateTargetCertificationDto } from './dto/update-target-certification.dto';
import { VerifyEmailCodeDto } from './dto/verify-email-code.dto';
import { JwtAuthGuard } from './jwt-auth.guard';
import { JwtPayload } from './jwt.strategy';

type RequestWithUser = Request & { user: JwtPayload };

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly attemptsService: AttemptsService,
    private readonly recommendationsService: RecommendationsService,
    private readonly examService: ExamService,
    private readonly reviewService: ReviewService,
    private readonly questionReportService: QuestionReportService,
  ) {}

  @Post('email/send-code')
  sendEmailCode(@Body() dto: SendEmailCodeDto, @Req() req: Request) {
    return this.authService.sendEmailCode(dto, extractClientIp(req));
  }

  @Post('email/verify')
  verifyEmailCode(@Body() dto: VerifyEmailCodeDto) {
    return this.authService.verifyEmailCode(dto);
  }

  @Post('signup')
  signup(@Body() signupDto: SignupDto) {
    return this.authService.signup(signupDto);
  }

  @Post('login')
  login(@Body() loginDto: LoginDto, @Req() req: Request) {
    return this.authService.login(loginDto, extractClientIp(req));
  }

  @Post('refresh')
  refresh(@Body() dto: RefreshTokenDto) {
    return this.authService.refreshAccessToken(dto.refreshToken);
  }

  @UseGuards(JwtAuthGuard)
  @Post('logout')
  logout(@Req() req: RequestWithUser) {
    return this.authService.logout(req.user.sub);
  }

  @Post('password/send-reset-code')
  sendPasswordResetCode(@Body() dto: SendEmailCodeDto, @Req() req: Request) {
    return this.authService.sendPasswordResetCode(dto, extractClientIp(req));
  }

  @Post('password/verify-reset-code')
  verifyPasswordResetCode(@Body() dto: VerifyEmailCodeDto) {
    return this.authService.verifyPasswordResetCode(dto);
  }

  @Post('password/reset')
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  me(@Req() req: RequestWithUser) {
    return this.authService.getProfile(req.user.sub);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me/study-calendar')
  studyCalendar(@Req() req: RequestWithUser, @Query('month') month?: string) {
    return this.attemptsService.getStudyCalendar(
      req.user.sub,
      parseStudyMonth(month),
    );
  }

  @UseGuards(JwtAuthGuard)
  @Patch('me/target-certification')
  updateTargetCertification(
    @Req() req: RequestWithUser,
    @Body() dto: UpdateTargetCertificationDto,
  ) {
    return this.authService.updateTargetCertification(req.user.sub, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('me/password')
  changePassword(@Req() req: RequestWithUser, @Body() dto: ChangePasswordDto) {
    return this.authService.changePassword(req.user.sub, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me/weak-categories')
  getMyWeakCategories(@Req() req: RequestWithUser) {
    return this.attemptsService.getPersonalWeakCategories(req.user.sub);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me/recommended-questions')
  getRecommendedQuestions(
    @Req() req: RequestWithUser,
    @Query('limit') limit?: string,
  ) {
    return this.recommendationsService.getRecommendedQuestions(
      req.user.sub,
      parseLimit(limit, 20, 50),
    );
  }

  @UseGuards(JwtAuthGuard)
  @Get('me/daily-questions')
  getDailyQuestions(
    @Req() req: RequestWithUser,
    @Query('limit') limit?: string,
  ) {
    return this.recommendationsService.getDailyQuestions(
      req.user.sub,
      parseLimit(limit, 5, 20),
    );
  }

  @UseGuards(JwtAuthGuard)
  @Get('me/weakness-comment')
  getWeaknessComment(@Req() req: RequestWithUser) {
    return this.recommendationsService.getWeaknessComment(req.user.sub);
  }

  @UseGuards(JwtAuthGuard)
  @Get('weak-categories/global')
  getGlobalWeakCategories() {
    return this.attemptsService.getGlobalWeakCategories();
  }

  @UseGuards(JwtAuthGuard)
  @Get('me/learning-stats')
  getMyLearningStats(@Req() req: RequestWithUser) {
    return this.attemptsService.getMyLearningStats(req.user.sub);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me/workbooks/:workbookId/review')
  getWorkbookReview(
    @Req() req: RequestWithUser,
    @Param('workbookId') workbookId: string,
  ) {
    return this.attemptsService.getWorkbookReviewSessions(
      req.user.sub,
      workbookId,
    );
  }

  @UseGuards(JwtAuthGuard)
  @Post('me/solved-workbooks/:workbookId')
  markSolved(
    @Req() req: RequestWithUser,
    @Param('workbookId') workbookId: string,
  ) {
    return this.authService.markWorkbookSolved(req.user.sub, workbookId);
  }

  @UseGuards(JwtAuthGuard)
  @Post('me/workbook-attempts')
  recordWorkbookAttempt(
    @Req() req: RequestWithUser,
    @Body() dto: RecordWorkbookAttemptDto,
  ) {
    return this.attemptsService.recordWorkbookAttempt(
      req.user.sub,
      req.user.role,
      dto,
    );
  }

  @UseGuards(JwtAuthGuard)
  @Post('me/exams')
  startExam(@Req() req: RequestWithUser, @Body() dto: StartExamDto) {
    return this.examService.start(req.user.sub, dto.certificationType);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me/exams')
  listExams(@Req() req: RequestWithUser) {
    return this.examService.list(req.user.sub);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me/exams/:examId')
  examDetail(@Req() req: RequestWithUser, @Param('examId') examId: string) {
    return this.examService.detail(req.user.sub, examId);
  }

  @UseGuards(JwtAuthGuard)
  @Post('me/exams/:examId/submit')
  submitExam(
    @Req() req: RequestWithUser,
    @Param('examId') examId: string,
    @Body() dto: GradeQuizDto,
  ) {
    return this.examService.submit(
      req.user.sub,
      req.user.role,
      examId,
      dto.answers,
    );
  }

  @UseGuards(JwtAuthGuard)
  @Get('me/reviews/summary')
  reviewSummary(@Req() req: RequestWithUser) {
    return this.reviewService.summary(req.user.sub);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me/reviews/due')
  dueReviews(@Req() req: RequestWithUser, @Query('limit') limit?: string) {
    return this.reviewService.dueQuestions(
      req.user.sub,
      parseLimit(limit, 20, 50),
    );
  }

  @UseGuards(JwtAuthGuard)
  @Post('me/question-reports')
  createQuestionReport(
    @Req() req: RequestWithUser,
    @Body() dto: CreateQuestionReportDto,
  ) {
    return this.questionReportService.create(req.user.sub, dto);
  }
}
