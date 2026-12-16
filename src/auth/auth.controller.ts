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
import { RecommendationsService } from '../analytics/recommendations.service';
import { parseLimit } from '../parse-limit';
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
}
