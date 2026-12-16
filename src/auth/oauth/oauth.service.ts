import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { env } from '../../env';
import { User } from '../../users/user.entity';
import { UsersService } from '../../users/users.service';
import { AuthService } from '../auth.service';
import { isInternalOAuthEmail, oauthPlaceholderEmail } from './oauth-email';
import { OAuthExchangeStore } from './oauth-exchange-store';
import {
  OAuthClient,
  currentOAuthConfig,
  providerAvailability,
} from './oauth-config';
import {
  NormalizedOAuthProfile,
  buildAuthorizeUrl,
  parseGoogleUserInfo,
  parseKakaoUserInfo,
} from './oauth-profile';
import {
  OAuthProviderName,
  sanitizeReturnTo,
  signOAuthState,
  verifyOAuthState,
} from './oauth-state';
import { UserOAuthAccount } from './user-oauth-account.entity';

type CallbackQuery = {
  code?: string;
  state?: string;
  error?: string;
};

@Injectable()
export class OAuthService {
  private readonly logger = new Logger(OAuthService.name);
  fetcher: (input: string, init?: RequestInit) => Promise<Response> = (
    input,
    init,
  ) => globalThis.fetch(input, init);

  constructor(
    private readonly usersService: UsersService,
    private readonly authService: AuthService,
    private readonly exchangeStore: OAuthExchangeStore,
    @InjectRepository(UserOAuthAccount)
    private readonly accounts: Repository<UserOAuthAccount>,
  ) {}

  providerFlags() {
    return providerAvailability(currentOAuthConfig());
  }

  startRedirect(providerRaw: string, returnTo?: string): string {
    const provider = this.parseProvider(providerRaw);
    const safeReturn = sanitizeReturnTo(returnTo);
    if (!provider) {
      throw new BadRequestException('지원하지 않는 로그인 제공자입니다.');
    }
    const client = this.clientFor(provider);
    if (!client) {
      throw new ServiceUnavailableException(
        `${provider === 'google' ? 'Google' : '카카오'} 로그인이 설정되어 있지 않습니다.`,
      );
    }
    const state = signOAuthState({
      provider,
      returnTo: safeReturn,
      secret: env.jwtSecret,
    });
    return buildAuthorizeUrl(
      provider,
      client.clientId,
      client.redirectUri,
      state,
    );
  }

  async handleCallback(
    providerRaw: string,
    query: CallbackQuery,
  ): Promise<string> {
    const frontend = currentOAuthConfig().frontendUrl;
    const provider = this.parseProvider(providerRaw);
    if (!provider) {
      return this.errorUrl(frontend, 'unknown_provider', '/');
    }
    if (query.error) {
      const parsed = query.state
        ? verifyOAuthState(query.state, env.jwtSecret, provider)
        : null;
      return this.errorUrl(
        frontend,
        'provider_denied',
        parsed?.returnTo ?? '/',
      );
    }
    if (!query.code || !query.state) {
      return this.errorUrl(frontend, 'missing_code', '/');
    }
    const state = verifyOAuthState(query.state, env.jwtSecret, provider);
    if (!state) {
      return this.errorUrl(frontend, 'invalid_state', '/');
    }
    const client = this.clientFor(provider);
    if (!client) {
      return this.errorUrl(frontend, 'not_configured', state.returnTo);
    }
    try {
      const profile = await this.fetchProfile(provider, client, query.code);
      const user = await this.resolveUser(profile);
      const code = this.exchangeStore.issue(user.id);
      return this.successUrl(frontend, code, state.returnTo);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'oauth failed';
      this.logger.warn(`OAuth callback failed: ${message}`);
      return this.errorUrl(frontend, 'provider_failed', state.returnTo);
    }
  }

  async exchange(code: string) {
    const userId = this.exchangeStore.consume(code.trim());
    if (!userId) {
      throw new UnauthorizedException(
        '인증 코드가 올바르지 않거나 만료되었습니다.',
      );
    }
    const user = await this.usersService.findByIdWithPassword(userId);
    if (!user) {
      throw new UnauthorizedException('사용자 정보를 찾을 수 없습니다.');
    }
    return this.authService.issueLoginForUser(user);
  }

  /**
   * a) 같은 제공자 계정이 이미 연결되어 있으면 그 사용자.
   * b) 검증된 이메일이 기존 사용자와 같으면 연결 후 로그인.
   * c) 아니면 새 사용자. 검증되지 않은 이메일은 기존 계정과 합치지 않는다.
   */
  async resolveUser(profile: NormalizedOAuthProfile): Promise<User> {
    const linked = await this.accounts.findOne({
      where: {
        provider: profile.provider,
        providerUserId: profile.providerUserId,
      },
    });
    if (linked) {
      const user = await this.usersService.findByIdWithPassword(linked.userId);
      if (!user) {
        throw new UnauthorizedException('사용자 정보를 찾을 수 없습니다.');
      }
      return user;
    }

    const verifiedEmail = this.linkableEmail(profile);
    if (verifiedEmail) {
      const existing = await this.usersService.findByEmail(verifiedEmail);
      if (existing) {
        await this.saveLink(existing.id, profile, verifiedEmail);
        return existing;
      }
      const created = await this.usersService.createUser({
        email: verifiedEmail,
        name: profile.name,
        password: null,
      });
      await this.saveLink(created.id, profile, verifiedEmail);
      return created;
    }

    const created = await this.usersService.createUser({
      email: oauthPlaceholderEmail(profile.provider, profile.providerUserId),
      name: profile.name,
      password: null,
    });
    await this.saveLink(created.id, profile, null);
    return created;
  }

  private linkableEmail(profile: NormalizedOAuthProfile): string | null {
    if (!profile.emailVerified || !profile.email) return null;
    const email = profile.email.toLowerCase().trim();
    if (!email || isInternalOAuthEmail(email)) return null;
    return email;
  }

  private async saveLink(
    userId: number,
    profile: NormalizedOAuthProfile,
    email: string | null,
  ) {
    try {
      await this.accounts.save(
        this.accounts.create({
          userId,
          provider: profile.provider,
          providerUserId: profile.providerUserId,
          email,
        }),
      );
    } catch (error) {
      const again = await this.accounts.findOne({
        where: {
          provider: profile.provider,
          providerUserId: profile.providerUserId,
        },
      });
      if (again) return;
      throw error;
    }
  }

  private async fetchProfile(
    provider: OAuthProviderName,
    client: OAuthClient,
    code: string,
  ): Promise<NormalizedOAuthProfile> {
    const accessToken = await this.exchangeProviderCode(provider, client, code);
    if (provider === 'google') {
      const body = await this.getJson(
        'https://openidconnect.googleapis.com/v1/userinfo',
        accessToken,
      );
      const profile = parseGoogleUserInfo(body);
      if (!profile) throw new Error('Google userinfo is missing sub');
      return profile;
    }
    const body = await this.getJson(
      'https://kapi.kakao.com/v2/user/me',
      accessToken,
    );
    const profile = parseKakaoUserInfo(body);
    if (!profile) throw new Error('Kakao userinfo is missing id');
    return profile;
  }

  private async exchangeProviderCode(
    provider: OAuthProviderName,
    client: OAuthClient,
    code: string,
  ): Promise<string> {
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: client.clientId,
      redirect_uri: client.redirectUri,
      code,
    });
    if (client.clientSecret) body.set('client_secret', client.clientSecret);
    const url =
      provider === 'google'
        ? 'https://oauth2.googleapis.com/token'
        : 'https://kauth.kakao.com/oauth/token';
    const response = await this.fetcher(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!response.ok) {
      throw new Error(`${provider} token exchange failed`);
    }
    const json = (await response.json()) as { access_token?: string };
    if (!json.access_token) throw new Error(`${provider} access token missing`);
    return json.access_token;
  }

  private async getJson(url: string, accessToken: string): Promise<unknown> {
    const response = await this.fetcher(url, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) throw new Error(`userinfo failed ${response.status}`);
    return response.json() as Promise<unknown>;
  }

  private clientFor(provider: OAuthProviderName): OAuthClient | null {
    const config = currentOAuthConfig();
    return provider === 'google' ? config.google : config.kakao;
  }

  private parseProvider(value: string): OAuthProviderName | null {
    if (value === 'google' || value === 'kakao') return value;
    return null;
  }

  private successUrl(frontend: string, code: string, returnTo: string) {
    const url = new URL('/auth/oauth/callback', frontend);
    url.searchParams.set('code', code);
    url.searchParams.set('returnTo', returnTo);
    return url.toString();
  }

  private errorUrl(frontend: string, error: string, returnTo: string) {
    const url = new URL('/auth/oauth/callback', frontend);
    url.searchParams.set('error', error);
    url.searchParams.set('returnTo', sanitizeReturnTo(returnTo));
    return url.toString();
  }
}
