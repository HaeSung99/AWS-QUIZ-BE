/** 저장된 정답·선택. 예전 행은 문자열, 복수 정답은 JSON 배열 문자열이다. */

export function answerList(
  value: string | string[] | null | undefined,
): string[] {
  if (value == null) return [];
  const raw = Array.isArray(value) ? value : [value];
  return raw.map((item) => item.trim()).filter((item) => item.length > 0);
}

/** 원소가 하나면 기존 문서처럼 문자열로 저장한다. */
export function storedAnswerValue(value: string | string[]): string | string[] {
  const list = answerList(value);
  if (list.length <= 1) return list[0] ?? '';
  return list;
}

export function answerCount(
  value: string | string[] | null | undefined,
): number {
  return answerList(value).length;
}

/**
 * 선택 집합과 정답 집합이 같을 때만 정답.
 * 문자열 하나인 기존 문항은 원소가 하나인 집합으로 읽는다.
 */
export function answersMatch(
  selected: string | string[] | null | undefined,
  correctAnswer: string | string[],
): boolean {
  const left = new Set(answerList(selected));
  const right = new Set(answerList(correctAnswer));
  if (left.size !== right.size) return false;
  for (const value of left) {
    if (!right.has(value)) return false;
  }
  return true;
}

/** 단일 값은 기존 오답 노트처럼 평문, 복수 정답만 JSON 배열로 저장한다. */
export function serializeStoredAnswer(
  value: string | string[] | null | undefined,
): string | null {
  if (value == null) return null;
  const list = answerList(value);
  if (list.length === 0) return '';
  if (list.length === 1) return list[0];
  return JSON.stringify(list);
}

export function parseStoredAnswer(
  value: string | null | undefined,
): string | string[] | null {
  if (value == null) return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith('[')) return value;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (
      Array.isArray(parsed) &&
      parsed.every((item) => typeof item === 'string')
    ) {
      return parsed;
    }
  } catch {
    return value;
  }
  return value;
}
