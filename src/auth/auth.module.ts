import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AnalyticsModule } from '../analytics/analytics.module';
import { env } from '../env';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { EmailCodeSendLog } from './email-code-send-log.entity';
import { EmailVerification } from './email-verification.entity';
import { JwtStrategy } from './jwt.strategy';
import { LoginAttempt } from './login-attempt.entity';
import { OAuthController } from './oauth/oauth.controller';
import { OAuthExchangeStore } from './oauth/oauth-exchange-store';
import { OAuthService } from './oauth/oauth.service';
import { UserOAuthAccount } from './oauth/user-oauth-account.entity';

@Module({
  imports: [
    UsersModule,
    AnalyticsModule,
    PassportModule,
    TypeOrmModule.forFeature([
      EmailVerification,
      EmailCodeSendLog,
      LoginAttempt,
      UserOAuthAccount,
    ]),
    JwtModule.register({
      secret: env.jwtSecret,
      signOptions: {
        expiresIn: env.jwtAccessExpires as `${number}${'s' | 'm' | 'h' | 'd'}`,
      },
    }),
  ],
  controllers: [AuthController, OAuthController],
  providers: [AuthService, JwtStrategy, OAuthService, OAuthExchangeStore],
})
export class AuthModule {}
