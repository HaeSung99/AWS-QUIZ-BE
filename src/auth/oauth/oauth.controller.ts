import { Body, Controller, Get, Param, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ExchangeOAuthCodeDto } from './exchange-oauth-code.dto';
import { OAuthService } from './oauth.service';

@Controller('auth/oauth')
export class OAuthController {
  constructor(private readonly oauthService: OAuthService) {}

  @Get('providers')
  providers() {
    return this.oauthService.providerFlags();
  }

  @Get(':provider/start')
  start(
    @Param('provider') provider: string,
    @Query('returnTo') returnTo: string | undefined,
    @Res() res: Response,
  ) {
    const location = this.oauthService.startRedirect(provider, returnTo);
    res.redirect(302, location);
  }

  @Get(':provider/callback')
  async callback(
    @Param('provider') provider: string,
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Res() res: Response,
  ) {
    const location = await this.oauthService.handleCallback(provider, {
      code,
      state,
      error,
    });
    res.redirect(302, location);
  }

  @Post('exchange')
  exchange(@Body() dto: ExchangeOAuthCodeDto) {
    return this.oauthService.exchange(dto.code);
  }
}
