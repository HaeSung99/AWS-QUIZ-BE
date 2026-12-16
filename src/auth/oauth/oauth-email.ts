/** 소셜 전용 계정에 넣는 내부 주소. 비밀번호 재설정 메일을 보내지 않는다. */
export function isInternalOAuthEmail(email: string): boolean {
  return email.toLowerCase().trim().endsWith('@oauth.local');
}

export function oauthPlaceholderEmail(
  provider: 'google' | 'kakao',
  providerUserId: string,
): string {
  const safe = providerUserId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80);
  return `${provider}_${safe || 'user'}@oauth.local`;
}
