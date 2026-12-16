import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

export type OAuthProviderName = 'google' | 'kakao';

const STATE_TTL_MS = 10 * 60 * 1000;

export function sanitizeReturnTo(value?: string | null): string {
  if (!value) return '/';
  if (!value.startsWith('/') || value.startsWith('//')) return '/';
  if (value.includes('\\') || value.includes('\0') || /[\r\n]/.test(value)) {
    return '/';
  }
  return value;
}

type StateBody = {
  n: string;
  p: OAuthProviderName;
  r: string;
  e: number;
};

export function signOAuthState(input: {
  provider: OAuthProviderName;
  returnTo: string;
  secret: string;
  now?: number;
  ttlMs?: number;
}): string {
  const body: StateBody = {
    n: randomBytes(16).toString('hex'),
    p: input.provider,
    r: sanitizeReturnTo(input.returnTo),
    e: (input.now ?? Date.now()) + (input.ttlMs ?? STATE_TTL_MS),
  };
  const encoded = Buffer.from(JSON.stringify(body)).toString('base64url');
  const sig = createHmac('sha256', input.secret)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyOAuthState(
  state: string,
  secret: string,
  expectedProvider: OAuthProviderName,
  now = Date.now(),
): { returnTo: string } | null {
  const dot = state.indexOf('.');
  if (dot <= 0) return null;
  const encoded = state.slice(0, dot);
  const sig = state.slice(dot + 1);
  if (!encoded || !sig || sig.includes('.')) return null;
  const expected = createHmac('sha256', secret)
    .update(encoded)
    .digest('base64url');
  const left = Buffer.from(sig);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right))
    return null;

  let body: StateBody;
  try {
    body = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as StateBody;
  } catch {
    return null;
  }
  if (body.p !== expectedProvider) return null;
  if (typeof body.e !== 'number' || body.e < now) return null;
  if (typeof body.r !== 'string') return null;
  return { returnTo: sanitizeReturnTo(body.r) };
}
