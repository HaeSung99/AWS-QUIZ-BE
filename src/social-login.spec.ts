import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { env } from './env';
import { AuthService } from './auth/auth.service';
import {
  currentOAuthConfig,
  providerAvailability,
} from './auth/oauth/oauth-config';
import { OAuthController } from './auth/oauth/oauth.controller';
import { OAuthExchangeStore } from './auth/oauth/oauth-exchange-store';
import { OAuthService } from './auth/oauth/oauth.service';
import { signOAuthState, verifyOAuthState } from './auth/oauth/oauth-state';
import { UserOAuthAccount } from './auth/oauth/user-oauth-account.entity';
import { UsersService } from './users/users.service';

type MemoryUser = {
  id: number;
  email: string;
  name: string;
  role: 'user' | 'admin';
  password: string | null;
  solvedWorkbookIds: string[];
  targetCertificationType: string | null;
};

function memoryStack() {
  const users: MemoryUser[] = [];
  const links: Array<{
    id: number;
    userId: number;
    provider: 'google' | 'kakao';
    providerUserId: string;
    email: string | null;
  }> = [];
  let nextUser = 1;
  let nextLink = 1;
  const usersService = {
    findByEmail(email: string) {
      const key = email.toLowerCase().trim();
      return Promise.resolve(users.find((user) => user.email === key) ?? null);
    },
    findByIdWithPassword(id: number) {
      return Promise.resolve(users.find((user) => user.id === id) ?? null);
    },
    createUser(input: {
      email: string;
      name: string;
      password: string | null;
    }) {
      const user: MemoryUser = {
        id: nextUser,
        email: input.email.toLowerCase().trim(),
        name: input.name,
        role: 'user',
        password: input.password,
        solvedWorkbookIds: [],
        targetCertificationType: null,
      };
      nextUser += 1;
      users.push(user);
      return Promise.resolve(user);
    },
  };
  const accounts = {
    findOne(options: {
      where: { provider: 'google' | 'kakao'; providerUserId: string };
    }) {
      return Promise.resolve(
        links.find(
          (link) =>
            link.provider === options.where.provider &&
            link.providerUserId === options.where.providerUserId,
        ) ?? null,
      );
    },
    create(row: {
      userId: number;
      provider: 'google' | 'kakao';
      providerUserId: string;
      email: string | null;
    }) {
      return row;
    },
    save(row: {
      userId: number;
      provider: 'google' | 'kakao';
      providerUserId: string;
      email: string | null;
    }) {
      const saved = { ...row, id: nextLink };
      nextLink += 1;
      links.push(saved);
      return Promise.resolve(saved);
    },
  };
  return { users, links, usersService, accounts };
}

function jsonResponse(body: unknown, ok = true) {
  return {
    ok,
    status: ok ? 200 : 400,
    json: () => Promise.resolve(body),
  } as Response;
}

describe('소셜 로그인', () => {
  const secret = env.jwtSecret;

  it('state는 위조와 만료와 제공자 불일치를 거절한다', () => {
    const state = signOAuthState({
      provider: 'google',
      returnTo: '/Quiz?daily=true',
      secret,
      now: 1_000,
      ttlMs: 50,
    });
    expect(verifyOAuthState(state, secret, 'google', 1_040)?.returnTo).toBe(
      '/Quiz?daily=true',
    );
    expect(verifyOAuthState(state, secret, 'kakao', 1_040)).toBeNull();
    expect(verifyOAuthState(state, secret, 'google', 2_000)).toBeNull();
    const tampered = `${state.slice(0, -1)}${state.endsWith('a') ? 'b' : 'a'}`;
    expect(verifyOAuthState(tampered, secret, 'google', 1_040)).toBeNull();
    expect(verifyOAuthState('not-a-state', secret, 'google')).toBeNull();
    expect(
      signOAuthState({
        provider: 'google',
        returnTo: 'https://evil.example',
        secret,
      }),
    ).toBeTruthy();
    const external = signOAuthState({
      provider: 'google',
      returnTo: '//evil.example',
      secret,
    });
    expect(verifyOAuthState(external, secret, 'google')?.returnTo).toBe('/');
  });

  it('제공자 설정 여부는 환경 변수를 반영한다', () => {
    expect(
      providerAvailability(
        currentOAuthConfig({
          GOOGLE_CLIENT_ID: 'gid',
          GOOGLE_CLIENT_SECRET: 'gsecret',
          GOOGLE_REDIRECT_URI:
            'http://localhost:3001/auth/oauth/google/callback',
          KAKAO_CLIENT_ID: '',
          KAKAO_REDIRECT_URI: '',
        }),
      ),
    ).toEqual({ google: true, kakao: false });
    expect(
      providerAvailability(
        currentOAuthConfig({
          KAKAO_CLIENT_ID: 'kid',
          KAKAO_REDIRECT_URI: 'http://localhost:3001/auth/oauth/kakao/callback',
        }),
      ),
    ).toEqual({ google: false, kakao: true });
  });

  it('Google 신규 가입은 교환 코드로 로그인되고 재사용은 401이다', async () => {
    const memory = memoryStack();
    const jwt = new JwtService({ secret });
    const store = new OAuthExchangeStore();
    const service = new OAuthService(
      memory.usersService as unknown as UsersService,
      {
        issueLoginForUser: (user: MemoryUser) => ({
          accessToken: jwt.sign({ sub: user.id, email: user.email }),
          refreshToken: 'refresh-token',
          user: {
            id: user.id,
            email: user.email,
            hasPassword: Boolean(user.password),
            oauthProviders: ['google'],
          },
        }),
      } as unknown as AuthService,
      store,
      memory.accounts as unknown as never,
    );
    service.fetcher = (url: string) => {
      if (url.includes('oauth2.googleapis.com')) {
        return Promise.resolve(jsonResponse({ access_token: 'google-access' }));
      }
      return Promise.resolve(
        jsonResponse({
          sub: 'google-sub-1',
          email: 'new-google@quiz.local',
          email_verified: true,
          name: '새 구글',
        }),
      );
    };

    const previous = {
      id: process.env.GOOGLE_CLIENT_ID,
      secret: process.env.GOOGLE_CLIENT_SECRET,
      redirect: process.env.GOOGLE_REDIRECT_URI,
      front: process.env.FRONTEND_URL,
    };
    process.env.GOOGLE_CLIENT_ID = 'gid';
    process.env.GOOGLE_CLIENT_SECRET = 'gsecret';
    process.env.GOOGLE_REDIRECT_URI =
      'http://localhost:3001/auth/oauth/google/callback';
    process.env.FRONTEND_URL = 'http://localhost:3000';
    try {
      const state = signOAuthState({
        provider: 'google',
        returnTo: '/mypage',
        secret,
      });
      const location = await service.handleCallback('google', {
        code: 'auth-code',
        state,
      });
      const url = new URL(location);
      const exchangeCode = url.searchParams.get('code') ?? '';
      expect(url.origin).toBe('http://localhost:3000');
      expect(url.pathname).toBe('/auth/oauth/callback');
      expect(url.searchParams.get('returnTo')).toBe('/mypage');
      expect(exchangeCode).toHaveLength(64);
      expect(memory.users).toHaveLength(1);
      expect(memory.users[0]?.password).toBeNull();
      expect(memory.users[0]?.email).toBe('new-google@quiz.local');

      const login = await service.exchange(exchangeCode);
      expect(jwt.verify<{ sub: number }>(login.accessToken).sub).toBe(
        memory.users[0]?.id,
      );
      await expect(service.exchange(exchangeCode)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    } finally {
      process.env.GOOGLE_CLIENT_ID = previous.id;
      process.env.GOOGLE_CLIENT_SECRET = previous.secret;
      process.env.GOOGLE_REDIRECT_URI = previous.redirect;
      process.env.FRONTEND_URL = previous.front;
    }
  });

  it('검증된 같은 이메일은 Google과 카카오 모두 기존 사용자에 연결한다', async () => {
    const memory = memoryStack();
    const existing = await memory.usersService.createUser({
      email: 'learner@quiz.local',
      name: '기존',
      password: 'hashed',
    });
    const service = new OAuthService(
      memory.usersService as unknown as UsersService,
      {} as AuthService,
      new OAuthExchangeStore(),
      memory.accounts as unknown as never,
    );

    const googleUser = await service.resolveUser({
      provider: 'google',
      providerUserId: 'g-1',
      email: 'Learner@quiz.local',
      emailVerified: true,
      name: '구글',
    });
    const kakaoUser = await service.resolveUser({
      provider: 'kakao',
      providerUserId: '42',
      email: 'learner@quiz.local',
      emailVerified: true,
      name: '카카오',
    });
    expect(googleUser.id).toBe(existing.id);
    expect(kakaoUser.id).toBe(existing.id);
    expect(memory.users).toHaveLength(1);
    expect(memory.links.map((link) => link.provider).sort()).toEqual([
      'google',
      'kakao',
    ]);
  });

  it('검증되지 않은 카카오 이메일은 기존 사용자와 합치지 않는다', async () => {
    const memory = memoryStack();
    const existing = await memory.usersService.createUser({
      email: 'learner@quiz.local',
      name: '기존',
      password: 'hashed',
    });
    const service = new OAuthService(
      memory.usersService as unknown as UsersService,
      {} as AuthService,
      new OAuthExchangeStore(),
      memory.accounts as unknown as never,
    );
    const unverified = await service.resolveUser({
      provider: 'kakao',
      providerUserId: '99',
      email: 'learner@quiz.local',
      emailVerified: false,
      name: '미인증',
    });
    const missing = await service.resolveUser({
      provider: 'kakao',
      providerUserId: '100',
      email: null,
      emailVerified: false,
      name: '이메일 없음',
    });
    expect(unverified.id).not.toBe(existing.id);
    expect(missing.id).not.toBe(existing.id);
    expect(unverified.id).not.toBe(missing.id);
    expect(unverified.email).toBe('kakao_99@oauth.local');
    expect(missing.email).toBe('kakao_100@oauth.local');
    expect(memory.links.every((link) => link.userId !== existing.id)).toBe(
      true,
    );
  });

  it('비밀번호가 없는 소셜 계정 로그인은 500 없이 401이다', async () => {
    const socialUser = {
      id: 9,
      email: 'kakao_9@oauth.local',
      name: '소셜',
      role: 'user' as const,
      password: null,
      solvedWorkbookIds: [],
      targetCertificationType: null,
    };
    const users = {
      findByEmail: jest.fn().mockResolvedValue(socialUser),
      findByIdWithPassword: jest.fn().mockResolvedValue(socialUser),
    };
    const query = {
      where: () => query,
      andWhere: () => query,
      getCount: () => Promise.resolve(0),
    };
    const sendLog = {
      save: jest.fn().mockResolvedValue(undefined),
      create: (row: unknown) => row,
      createQueryBuilder: () => query,
    };
    const verificationSave = jest.fn();
    const auth = new AuthService(
      users as unknown as UsersService,
      new JwtService({ secret }),
      {
        findOne: jest.fn().mockResolvedValue(null),
        save: verificationSave,
      } as never,
      sendLog as never,
      {
        createQueryBuilder: () => query,
        delete: jest.fn(),
        save: jest.fn(),
        create: (row: unknown) => row,
      } as never,
      { find: jest.fn().mockResolvedValue([]) } as never,
    );

    await expect(
      auth.login(
        { email: 'kakao_9@oauth.local', password: 'not-a-password' },
        '127.0.0.1',
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    await expect(
      auth.changePassword(9, {
        currentPassword: 'not-a-password',
        newPassword: '12345678',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    users.findByEmail.mockResolvedValueOnce({
      id: 9,
      email: 'kakao_9@oauth.local',
      password: null,
    });
    const reset = await auth.sendPasswordResetCode(
      { email: 'kakao_9@oauth.local' },
      '127.0.0.1',
    );
    expect(reset.message).toContain('인증코드를 보냈습니다');
    expect(verificationSave).not.toHaveBeenCalled();
  });
});

describe('소셜 로그인 HTTP', () => {
  const keys = [
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
    'GOOGLE_REDIRECT_URI',
    'KAKAO_CLIENT_ID',
    'KAKAO_CLIENT_SECRET',
    'KAKAO_REDIRECT_URI',
    'FRONTEND_URL',
  ] as const;
  const previous: Record<string, string | undefined> = {};

  beforeAll(() => {
    for (const key of keys) previous[key] = process.env[key];
  });

  afterAll(() => {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });

  async function app() {
    const moduleRef = await Test.createTestingModule({
      controllers: [OAuthController],
      providers: [
        OAuthService,
        OAuthExchangeStore,
        { provide: UsersService, useValue: {} },
        { provide: AuthService, useValue: {} },
        { provide: getRepositoryToken(UserOAuthAccount), useValue: {} },
      ],
    }).compile();
    const nest = moduleRef.createNestApplication();
    await nest.init();
    return nest;
  }

  it('providers와 google start는 설정에 따라 갈린다', async () => {
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;
    delete process.env.GOOGLE_REDIRECT_URI;
    delete process.env.KAKAO_CLIENT_ID;
    delete process.env.KAKAO_REDIRECT_URI;
    const off = await app();
    const server = off.getHttpServer() as Parameters<typeof request>[0];
    const flags = await request(server)
      .get('/auth/oauth/providers')
      .expect(200);
    expect(flags.body).toEqual({ google: false, kakao: false });
    await request(server).get('/auth/oauth/google/start').expect(503);
    await request(server)
      .post('/auth/oauth/exchange')
      .send({ code: 'a'.repeat(64) })
      .expect(401);
    await off.close();

    process.env.GOOGLE_CLIENT_ID = 'gid';
    process.env.GOOGLE_CLIENT_SECRET = 'gsecret';
    process.env.GOOGLE_REDIRECT_URI =
      'http://localhost:3001/auth/oauth/google/callback';
    const on = await app();
    const onServer = on.getHttpServer() as Parameters<typeof request>[0];
    const enabled = await request(onServer)
      .get('/auth/oauth/providers')
      .expect(200);
    expect(enabled.body).toEqual({ google: true, kakao: false });
    const start = await request(onServer)
      .get('/auth/oauth/google/start?returnTo=//evil.example')
      .expect(302);
    const location = String(start.headers.location);
    expect(
      location.startsWith('https://accounts.google.com/o/oauth2/v2/auth'),
    ).toBe(true);
    expect(location).toContain('scope=openid+email+profile');
    const state = new URL(location).searchParams.get('state') ?? '';
    expect(verifyOAuthState(state, env.jwtSecret, 'google')?.returnTo).toBe(
      '/',
    );
    await on.close();
  });
});
