export type OAuthClient = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
};

export type OAuthConfig = {
  frontendUrl: string;
  google: OAuthClient | null;
  kakao: OAuthClient | null;
};

function filled(value: string | undefined): string {
  return value?.trim() ?? '';
}

/** 요청마다 환경 변수를 읽는다. 비어 있으면 그 제공자는 꺼진 것이다. */
export function currentOAuthConfig(
  source: NodeJS.ProcessEnv = process.env,
): OAuthConfig {
  const googleId = filled(source.GOOGLE_CLIENT_ID);
  const googleSecret = filled(source.GOOGLE_CLIENT_SECRET);
  const googleRedirect = filled(source.GOOGLE_REDIRECT_URI);
  const kakaoId = filled(source.KAKAO_CLIENT_ID);
  const kakaoRedirect = filled(source.KAKAO_REDIRECT_URI);
  return {
    frontendUrl: filled(source.FRONTEND_URL) || 'http://localhost:3000',
    google:
      googleId && googleSecret && googleRedirect
        ? {
            clientId: googleId,
            clientSecret: googleSecret,
            redirectUri: googleRedirect,
          }
        : null,
    kakao:
      kakaoId && kakaoRedirect
        ? {
            clientId: kakaoId,
            clientSecret: filled(source.KAKAO_CLIENT_SECRET),
            redirectUri: kakaoRedirect,
          }
        : null,
  };
}

export function providerAvailability(config: OAuthConfig) {
  return { google: Boolean(config.google), kakao: Boolean(config.kakao) };
}
