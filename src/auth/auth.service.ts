import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import { compare, hash } from 'bcryptjs';
import { randomInt, randomUUID } from 'crypto';
import * as nodemailer from 'nodemailer';
import { Repository } from 'typeorm';
import { EMAIL_SEND_LIMIT_SQL } from './email-limit';
import { env } from '../env';
import { UsersService } from '../users/users.service';
import { exposeDevCode } from './dev-code';
import { isInternalOAuthEmail } from './oauth/oauth-email';
import {
  OAuthProvider,
  UserOAuthAccount,
} from './oauth/user-oauth-account.entity';
import { EmailCodeSendLog } from './email-code-send-log.entity';
import { EmailVerification } from './email-verification.entity';
import { ChangePasswordDto } from './dto/change-password.dto';
import { LoginDto } from './dto/login.dto';
import { LoginAttempt } from './login-attempt.entity';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { SendEmailCodeDto } from './dto/send-email-code.dto';
import { SignupDto } from './dto/signup.dto';
import { UpdateTargetCertificationDto } from './dto/update-target-certification.dto';
import { VerifyEmailCodeDto } from './dto/verify-email-code.dto';

const EMAIL_RESEND_COOLDOWN_MS = 120_000;
const IP_SEND_MAX_PER_HOUR = 10;
const IP_SEND_MAX_PER_KST_DAY = 20;
const SIGNUP_EMAIL_PURPOSE = 'signup' as const;
const PASSWORD_RESET_EMAIL_PURPOSE = 'password_reset' as const;
const REFRESH_TOKEN_TTL_DAYS = 7;
const LOGIN_FAILURE_MESSAGE = '이메일 또는 비밀번호가 올바르지 않습니다.';
const EMAIL_CODE_ACCEPTED_MESSAGE =
  '입력한 이메일로 인증코드를 보냈습니다. 메일이 오지 않으면 이메일을 확인해 주세요.';
const EMAIL_CODE_REJECTED_MESSAGE =
  '인증코드가 올바르지 않거나 만료되었습니다.';
const ACCOUNT_FLOW_REJECTED_MESSAGE =
  '요청을 진행할 수 없습니다. 이메일 인증을 확인해 주세요.';
const LOGIN_FAIL_LIMIT = 10;
/** 없는 계정도 bcrypt 비교를 한 번 해서 응답 시간으로 가입 여부가 드러나지 않게 한다. */
const DUMMY_PASSWORD_HASH =
  '$2b$10$8TU4uempKFIVzbCA3onjzexQ3s8bNvdzxL65lGAR4DJ0RbrhKa3he';

type EmailPurpose = 'signup' | 'password_reset';

type PublicUser = {
  id: number;
  email: string;
  name: string;
  role: 'user' | 'admin';
  targetCertificationType: string | null;
  solvedWorkbookIds: string[];
  hasPassword: boolean;
  oauthProviders: OAuthProvider[];
};

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    @InjectRepository(EmailVerification)
    private readonly emailVerificationRepository: Repository<EmailVerification>,
    @InjectRepository(EmailCodeSendLog)
    private readonly emailCodeSendLogRepository: Repository<EmailCodeSendLog>,
    @InjectRepository(LoginAttempt)
    private readonly loginAttemptRepository: Repository<LoginAttempt>,
    @InjectRepository(UserOAuthAccount)
    private readonly oauthAccounts: Repository<UserOAuthAccount>,
  ) {}

  private normalizeEmail(email: string) {
    return email.toLowerCase().trim();
  }

  private toPublicUser(user: {
    id: number;
    email: string;
    name: string;
    role: 'user' | 'admin';
    targetCertificationType?: string | null;
    solvedWorkbookIds?: string[] | null;
  }): Omit<PublicUser, 'hasPassword' | 'oauthProviders'> {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      targetCertificationType: user.targetCertificationType ?? null,
      solvedWorkbookIds: Array.isArray(user.solvedWorkbookIds)
        ? user.solvedWorkbookIds
        : [],
    };
  }

  private createCode() {
    return randomInt(0, 1_000_000).toString().padStart(6, '0');
  }

  private buildVerificationEmailHtml(code: string, purpose: EmailPurpose) {
    const intro =
      purpose === 'signup'
        ? '회원가입을 위해 아래 인증번호를 입력해주세요.'
        : '비밀번호 재설정을 위해 아래 인증번호를 입력해주세요.';
    const title =
      purpose === 'signup'
        ? 'AWS Quiz KR 이메일 인증'
        : 'AWS Quiz KR 비밀번호 재설정';
    return `
      <div style="margin:0;padding:0;background-color:#f5f7fb;font-family:Arial,'Apple SD Gothic Neo','Noto Sans KR',sans-serif;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px;">
          <tr>
            <td align="center">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e5e7eb;border-radius:14px;overflow:hidden;">
                <tr>
                  <td style="background:#0f172a;padding:18px 24px;color:#f8fafc;font-size:18px;font-weight:700;">
                    ${title}
                  </td>
                </tr>
                <tr>
                  <td style="padding:24px;color:#111827;line-height:1.6;font-size:14px;">
                    안녕하세요.<br/>
                    AWS Quiz KR은 개발자로서 AWS 개념을 실전 퀴즈로 학습할 수 있도록 만든 서비스입니다.<br/>
                    ${intro}
                    <div style="margin:18px 0;padding:16px 12px;background:#f8fafc;border:1px dashed #cbd5e1;border-radius:10px;text-align:center;">
                      <span style="display:inline-block;font-size:30px;letter-spacing:7px;font-weight:700;color:#0f172a;">${code}</span>
                    </div>
                    <p style="margin:0;color:#6b7280;font-size:13px;">
                      인증번호는 <strong style="color:#111827;">10분</strong> 동안만 유효합니다.
                    </p>
                    <p style="margin:12px 0 0;color:#6b7280;font-size:13px;">
                      현재 테스트 버전 특성상 데이터 손실 가능성이 있으며, 보안 설정 변경이 있을 수 있으니
                      민감한 비밀번호 재사용은 피해주세요.
                    </p>
                    <p style="margin:12px 0 0;color:#6b7280;font-size:13px;">
                      앞으로 다양한 기능을 계속 적용해 나갈 예정입니다. 사용 중 개선사항이나 문의사항이
                      있다면 언제든지 전달해주시면 큰 도움이 됩니다.
                    </p>
                    <p style="margin:14px 0 0;color:#6b7280;font-size:13px;">
                      본인이 요청하지 않았다면 이 메일을 무시해 주세요.
                    </p>
                  </td>
                </tr>
                <tr>
                  <td style="padding:14px 24px;background:#f8fafc;border-top:1px solid #e5e7eb;color:#94a3b8;font-size:12px;">
                    © AWS Quiz KR
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </div>
    `;
  }

  private async sendVerificationEmail(
    email: string,
    code: string,
    purpose: EmailPurpose,
  ) {
    const { host, port, user, pass, from } = env.smtp;
    const ready = Boolean(host && port && user && pass && from);
    if (!ready) return false;

    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
    });
    const subject =
      purpose === 'signup'
        ? '[AWS Quiz KR] 이메일 인증코드'
        : '[AWS Quiz KR] 비밀번호 재설정 인증코드';
    await transporter.sendMail({
      from,
      to: email,
      subject,
      text: `인증코드: ${code}\n인증번호는 10분 동안 유효합니다.`,
      html: this.buildVerificationEmailHtml(code, purpose),
    });
    return true;
  }

  private async enforceEmailSendLimits(ip: string) {
    const sendsLastHour = await this.emailCodeSendLogRepository
      .createQueryBuilder('log')
      .where('log.ip = :ip', { ip })
      .andWhere(EMAIL_SEND_LIMIT_SQL.hourly)
      .getCount();
    if (sendsLastHour >= IP_SEND_MAX_PER_HOUR) {
      throw new HttpException(
        '같은 네트워크에서 인증메일 요청이 너무 많습니다. 1시간 후 다시 시도해 주세요.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const sendsTodayKst = await this.emailCodeSendLogRepository
      .createQueryBuilder('log')
      .where('log.ip = :ip', { ip })
      .andWhere(EMAIL_SEND_LIMIT_SQL.daily)
      .getCount();
    if (sendsTodayKst >= IP_SEND_MAX_PER_KST_DAY) {
      throw new HttpException(
        '오늘 이 네트워크에서 보낼 수 있는 인증메일 횟수를 초과했습니다. 내일 다시 시도해 주세요.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async issueEmailCode(input: {
    emailRaw: string;
    purpose: EmailPurpose;
    clientIp: string;
    /** 가입은 없는 계정, 재설정은 있는 계정에만 실제로 보낸다. */
    sendWhenUserExists: boolean;
  }) {
    const ip = (input.clientIp || '0.0.0.0').slice(0, 128);
    await this.enforceEmailSendLimits(ip);

    const email = this.normalizeEmail(input.emailRaw);
    const existingUser = await this.usersService.findByEmail(email);
    const shouldSend =
      input.purpose === PASSWORD_RESET_EMAIL_PURPOSE &&
      isInternalOAuthEmail(email)
        ? false
        : input.sendWhenUserExists
          ? Boolean(existingUser)
          : !existingUser;

    const existingVerification = await this.emailVerificationRepository.findOne(
      { where: { email, purpose: input.purpose } },
    );
    if (shouldSend && existingVerification?.lastSentAt) {
      const elapsed = Date.now() - existingVerification.lastSentAt.getTime();
      if (elapsed < EMAIL_RESEND_COOLDOWN_MS) {
        const waitSec = Math.ceil((EMAIL_RESEND_COOLDOWN_MS - elapsed) / 1000);
        throw new HttpException(
          `같은 이메일로는 ${Math.round(EMAIL_RESEND_COOLDOWN_MS / 1000)}초에 한 번만 인증메일을 보낼 수 있습니다. 약 ${waitSec}초 후 다시 시도해 주세요.`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    const code = this.createCode();
    // 보내지 않는 경우에도 해시 시간을 맞춰 응답 속도로 존재 여부를 드러내지 않는다.
    const codeHash = await hash(code, 10);
    await this.emailCodeSendLogRepository.save(
      this.emailCodeSendLogRepository.create({ ip }),
    );

    if (!shouldSend) {
      return {
        message: EMAIL_CODE_ACCEPTED_MESSAGE,
        expiresInSeconds: 600,
      };
    }

    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    const sent = await this.sendVerificationEmail(email, code, input.purpose);
    const sentAt = new Date();

    if (existingVerification) {
      existingVerification.codeHash = codeHash;
      existingVerification.expiresAt = expiresAt;
      existingVerification.verifiedAt = null;
      existingVerification.lastSentAt = sentAt;
      await this.emailVerificationRepository.save(existingVerification);
    } else {
      await this.emailVerificationRepository.save(
        this.emailVerificationRepository.create({
          email,
          purpose: input.purpose,
          codeHash,
          expiresAt,
          verifiedAt: null,
          lastSentAt: sentAt,
        }),
      );
    }

    return {
      message: EMAIL_CODE_ACCEPTED_MESSAGE,
      expiresInSeconds: 600,
      devCode: exposeDevCode(env.nodeEnv, sent) ? code : undefined,
    };
  }

  private async verifyPurposeCode(
    dto: VerifyEmailCodeDto,
    purpose: EmailPurpose,
    userMustExist: boolean,
  ) {
    const email = this.normalizeEmail(dto.email);
    const user = await this.usersService.findByEmail(email);
    const existenceOk = userMustExist ? Boolean(user) : !user;
    const record = await this.emailVerificationRepository.findOne({
      where: { email, purpose },
    });
    const expired = !record || record.expiresAt.getTime() < Date.now();
    const matched =
      record && !expired
        ? await compare(dto.code.trim(), record.codeHash)
        : false;
    if (!existenceOk || !record || expired || !matched) {
      throw new UnauthorizedException(EMAIL_CODE_REJECTED_MESSAGE);
    }

    record.verifiedAt = new Date();
    await this.emailVerificationRepository.save(record);
    return { verified: true };
  }

  private async isEmailVerified(email: string, purpose: EmailPurpose) {
    const verification = await this.emailVerificationRepository.findOne({
      where: { email, purpose },
    });
    return Boolean(
      verification?.verifiedAt &&
      verification.expiresAt.getTime() >= Date.now(),
    );
  }

  async sendEmailCode(dto: SendEmailCodeDto, clientIp: string) {
    return this.issueEmailCode({
      emailRaw: dto.email,
      purpose: SIGNUP_EMAIL_PURPOSE,
      clientIp,
      sendWhenUserExists: false,
    });
  }

  async verifyEmailCode(dto: VerifyEmailCodeDto) {
    return this.verifyPurposeCode(dto, SIGNUP_EMAIL_PURPOSE, false);
  }

  async sendPasswordResetCode(dto: SendEmailCodeDto, clientIp: string) {
    return this.issueEmailCode({
      emailRaw: dto.email,
      purpose: PASSWORD_RESET_EMAIL_PURPOSE,
      clientIp,
      sendWhenUserExists: true,
    });
  }

  async verifyPasswordResetCode(dto: VerifyEmailCodeDto) {
    return this.verifyPurposeCode(dto, PASSWORD_RESET_EMAIL_PURPOSE, true);
  }

  async signup(signupDto: SignupDto) {
    const email = this.normalizeEmail(signupDto.email);
    const existingUser = await this.usersService.findByEmail(email);
    if (
      existingUser ||
      !(await this.isEmailVerified(email, SIGNUP_EMAIL_PURPOSE))
    ) {
      throw new UnauthorizedException(ACCOUNT_FLOW_REJECTED_MESSAGE);
    }

    const hashedPassword = await hash(signupDto.password, 10);
    const user = await this.usersService.createUser({
      email,
      name: signupDto.name,
      password: hashedPassword,
      targetCertificationType: signupDto.targetCertificationType,
    });
    await this.emailVerificationRepository.delete({
      email,
      purpose: SIGNUP_EMAIL_PURPOSE,
    });
    return this.issueLoginForUser(user);
  }

  private async assertLoginAllowed(ip: string) {
    // JS Date를 넘기면 TypeORM timezone(+09:00) 때문에 비교 시각이 밀린다.
    // 저장된 createdAt과 같은 세션 시계로 15분을 계산한다.
    const fails = await this.loginAttemptRepository
      .createQueryBuilder('attempt')
      .where('attempt.ip = :ip', { ip })
      .andWhere('attempt.createdAt > NOW(6) - INTERVAL 15 MINUTE')
      .getCount();
    if (fails >= LOGIN_FAIL_LIMIT) {
      throw new HttpException(
        '로그인 시도가 너무 많습니다. 15분 후 다시 시도해 주세요.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async recordLoginFailure(ip: string, email: string) {
    await this.loginAttemptRepository.save(
      this.loginAttemptRepository.create({ ip, email }),
    );
  }

  async login(loginDto: LoginDto, clientIp: string) {
    const ip = (clientIp || '0.0.0.0').slice(0, 128);
    await this.assertLoginAllowed(ip);

    const email = this.normalizeEmail(loginDto.email);
    const user = await this.usersService.findByEmail(email);
    const passwordMatched = await this.passwordMatches(
      loginDto.password,
      user?.password,
    );
    if (!user || !passwordMatched) {
      await this.recordLoginFailure(ip, email);
      throw new UnauthorizedException(LOGIN_FAILURE_MESSAGE);
    }

    await this.loginAttemptRepository.delete({ ip });
    return this.issueLoginForUser(user);
  }

  /** 비밀번호가 없는 소셜 계정도 bcrypt를 한 번 돌려 500과 시간 차이를 막는다. */
  private async passwordMatches(
    plain: string,
    passwordHash: string | null | undefined,
  ): Promise<boolean> {
    if (!passwordHash) {
      await compare(plain, DUMMY_PASSWORD_HASH);
      return false;
    }
    return compare(plain, passwordHash);
  }

  async getProfile(userId: number) {
    const user = await this.usersService.findByIdWithPassword(userId);
    if (!user) {
      throw new UnauthorizedException('사용자 정보를 찾을 수 없습니다.');
    }
    return { user: await this.withAccountFlags(user) };
  }

  async markWorkbookSolved(userId: number, workbookId: string) {
    const solvedWorkbookIds = await this.usersService.addSolvedWorkbook(
      userId,
      workbookId.trim(),
    );
    return { solvedWorkbookIds };
  }

  async updateTargetCertification(
    userId: number,
    dto: UpdateTargetCertificationDto,
  ) {
    const user = await this.usersService.updateTargetCertification(
      userId,
      dto.targetCertificationType,
    );
    if (!user) {
      throw new UnauthorizedException('사용자 정보를 찾을 수 없습니다.');
    }
    return { user: await this.withAccountFlags(user) };
  }

  async changePassword(userId: number, dto: ChangePasswordDto) {
    const user = await this.usersService.findByIdWithPassword(userId);
    if (!user) {
      throw new UnauthorizedException('사용자 정보를 찾을 수 없습니다.');
    }
    if (!user.password) {
      throw new BadRequestException(
        '비밀번호가 설정되어 있지 않습니다. 등록된 이메일이 있으면 비밀번호 재설정을 이용해 주세요.',
      );
    }
    const matched = await compare(dto.currentPassword, user.password);
    if (!matched) {
      throw new UnauthorizedException('현재 비밀번호가 올바르지 않습니다.');
    }
    const hashedPassword = await hash(dto.newPassword, 10);
    await this.usersService.updatePassword(userId, hashedPassword);
    await this.usersService.clearRefreshToken(userId);
    return { changed: true };
  }

  async resetPassword(dto: ResetPasswordDto) {
    const email = this.normalizeEmail(dto.email);
    const user = await this.usersService.findByEmail(email);
    if (
      !user ||
      isInternalOAuthEmail(email) ||
      !(await this.isEmailVerified(email, PASSWORD_RESET_EMAIL_PURPOSE))
    ) {
      throw new UnauthorizedException(ACCOUNT_FLOW_REJECTED_MESSAGE);
    }

    const hashedPassword = await hash(dto.newPassword, 10);
    await this.usersService.updatePassword(user.id, hashedPassword);
    await this.usersService.clearRefreshToken(user.id);
    await this.emailVerificationRepository.delete({
      email,
      purpose: PASSWORD_RESET_EMAIL_PURPOSE,
    });
    return { reset: true };
  }

  async issueLoginForUser(user: {
    id: number;
    email: string;
    name: string;
    role: 'user' | 'admin';
    targetCertificationType?: string | null;
    solvedWorkbookIds?: string[] | null;
    password?: string | null;
  }) {
    return this.issueAuthTokens(await this.withAccountFlags(user));
  }

  private async withAccountFlags(user: {
    id: number;
    email: string;
    name: string;
    role: 'user' | 'admin';
    targetCertificationType?: string | null;
    solvedWorkbookIds?: string[] | null;
    password?: string | null;
  }): Promise<PublicUser> {
    const password =
      user.password !== undefined
        ? user.password
        : (await this.usersService.findByIdWithPassword(user.id))?.password;
    const links = await this.oauthAccounts.find({
      where: { userId: user.id },
      order: { provider: 'ASC' },
    });
    return {
      ...this.toPublicUser(user),
      hasPassword: Boolean(password),
      oauthProviders: links.map((link) => link.provider),
    };
  }

  private async issueAuthTokens(user: PublicUser) {
    const payload = {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    };
    const accessToken = this.jwtService.sign(payload, {
      expiresIn: env.jwtAccessExpires as `${number}${'s' | 'm' | 'h' | 'd'}`,
    });
    const refreshToken = await this.rotateRefreshToken(user.id);
    return { accessToken, refreshToken, user };
  }

  private refreshTokenExpiresAt() {
    return new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
  }

  private async rotateRefreshToken(userId: number): Promise<string> {
    const raw = `${userId}.${randomUUID()}`;
    const refreshTokenHash = await hash(raw, 10);
    await this.usersService.setRefreshToken(
      userId,
      refreshTokenHash,
      this.refreshTokenExpiresAt(),
    );
    return raw;
  }

  async refreshAccessToken(refreshToken: string) {
    const trimmed = refreshToken.trim();
    const dotIdx = trimmed.indexOf('.');
    if (dotIdx <= 0) {
      throw new UnauthorizedException('유효하지 않은 리프레시 토큰입니다.');
    }

    const userId = Number(trimmed.slice(0, dotIdx));
    if (!Number.isFinite(userId) || userId <= 0) {
      throw new UnauthorizedException('유효하지 않은 리프레시 토큰입니다.');
    }

    const user = await this.usersService.findByIdForRefresh(userId);
    if (!user?.refreshToken || !user.refreshTokenExpiresAt) {
      throw new UnauthorizedException(
        '세션이 만료되었습니다. 다시 로그인해주세요.',
      );
    }
    if (user.refreshTokenExpiresAt.getTime() < Date.now()) {
      await this.usersService.clearRefreshToken(userId);
      throw new UnauthorizedException(
        '세션이 만료되었습니다. 다시 로그인해주세요.',
      );
    }

    const matched = await compare(trimmed, user.refreshToken);
    if (!matched) {
      await this.usersService.clearRefreshToken(userId);
      throw new UnauthorizedException('유효하지 않은 리프레시 토큰입니다.');
    }

    return this.issueLoginForUser(user);
  }

  async logout(userId: number) {
    await this.usersService.clearRefreshToken(userId);
    return { loggedOut: true };
  }
}
