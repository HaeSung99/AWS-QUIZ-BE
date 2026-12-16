export const WEAKNESS_REGENERATION_LIMIT = 3;

export type WeaknessCacheDecision = 'create' | 'use' | 'regenerate' | 'limit';

/** 해시가 같을 때는 그대로 두고, 다를 때만 재생성한다. 재생성은 하루에 3회까지. */
export function weaknessCacheDecision(input: {
  cachedHash: string | null;
  nextHash: string;
  regenerationCount: number;
}): WeaknessCacheDecision {
  if (!input.cachedHash) return 'create';
  if (input.cachedHash === input.nextHash) return 'use';
  if (input.regenerationCount >= WEAKNESS_REGENERATION_LIMIT) return 'limit';
  return 'regenerate';
}
