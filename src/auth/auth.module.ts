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

@Module({
  imports: [
    UsersModule,
    AnalyticsModule,
    PassportModule,
    TypeOrmModule.forFeature([
      EmailVerification,
      EmailCodeSendLog,
      LoginAttempt,
    ]),
    JwtModule.register({
      secret: env.jwtSecret,
      signOptions: {
        expiresIn: env.jwtAccessExpires as `${number}${'s' | 'm' | 'h' | 'd'}`,
      },
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy],
})
export class AuthModule {}
