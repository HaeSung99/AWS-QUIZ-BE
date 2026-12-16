import { OAuthProviderName } from './oauth-state';

export type NormalizedOAuthProfile = {
  provider: OAuthProviderName;
  providerUserId: string;
  email: string | null;
  emailVerified: boolean;
  name: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object') return null;
  return value as Record<string, unknown>;
}

function clipName(value: string, fallback: string): string {
  const trimmed = value.trim().slice(0, 100);
  return trimmed || fallback;
}

export function parseGoogleUserInfo(
  body: unknown,
): NormalizedOAuthProfile | null {
  const row = asRecord(body);
  const sub = typeof row?.sub === 'string' ? row.sub.trim() : '';
  if (!row || !sub) return null;
  const email = typeof row.email === 'string' ? row.email.trim() : '';
  const verified = row.email_verified === true && email.length > 0;
  const name = typeof row.name === 'string' ? row.name : '';
  return {
    provider: 'google',
    providerUserId: sub,
    email: email || null,
    emailVerified: verified,
    name: clipName(name, 'Google 사용자'),
  };
}

export function parseKakaoUserInfo(
  body: unknown,
): NormalizedOAuthProfile | null {
  const row = asRecord(body);
  const id = row?.id;
  const providerUserId =
    typeof id === 'number' || typeof id === 'string' ? String(id).trim() : '';
  if (!providerUserId) return null;
  const account = asRecord(row?.kakao_account);
  const email = typeof account?.email === 'string' ? account.email.trim() : '';
  const verified =
    account?.is_email_valid === true &&
    account?.is_email_verified === true &&
    email.length > 0;
  const profile = asRecord(account?.profile);
  const nickname =
    typeof profile?.nickname === 'string' ? profile.nickname : '';
  return {
    provider: 'kakao',
    providerUserId,
    email: email || null,
    emailVerified: verified,
    name: clipName(nickname, '카카오 사용자'),
  };
}

export function buildAuthorizeUrl(
  provider: OAuthProviderName,
  clientId: string,
  redirectUri: string,
  state: string,
): string {
  if (provider === 'google') {
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid email profile');
    url.searchParams.set('state', state);
    return url.toString();
  }
  const url = new URL('https://kauth.kakao.com/oauth/authorize');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', state);
  return url.toString();
}
