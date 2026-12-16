export const SCALED_SCORE_MAX = 1000;

/** 정답 비율을 1000점으로 늘린 값이다. AWS 시험의 스케일 점수·합격선이 아니다. */
export const SCALED_SCORE_NOTE =
  '1000점 환산은 정답 수 비율을 그대로 늘린 값이며, AWS 실제 시험의 채점 방식이나 합격 점수가 아닙니다.';

export type DomainScore = {
  category: string;
  total: number;
  correctCount: number;
  accuracy: number;
};

export function scaledScore(correctCount: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((correctCount / total) * SCALED_SCORE_MAX);
}

export function domainScores(
  rows: Array<{ questionCategory: string; isCorrect: boolean }>,
): DomainScore[] {
  const grouped = new Map<string, { total: number; correctCount: number }>();
  for (const row of rows) {
    const current = grouped.get(row.questionCategory) ?? {
      total: 0,
      correctCount: 0,
    };
    current.total += 1;
    if (row.isCorrect) current.correctCount += 1;
    grouped.set(row.questionCategory, current);
  }
  return [...grouped.entries()]
    .map(([category, value]) => ({
      category,
      total: value.total,
      correctCount: value.correctCount,
      accuracy:
        value.total > 0
          ? Number(((value.correctCount / value.total) * 100).toFixed(1))
          : 0,
    }))
    .sort((a, b) => a.category.localeCompare(b.category, 'ko'));
}

/** 자격증별 기본 문항 수·제한 시간. 공개 문항이 적으면 있는 만큼만 낸다. */
export const EXAM_PRESETS: Record<string, { count: number; minutes: number }> =
  {
    'SAA-C03': { count: 65, minutes: 130 },
    'CLF-C02': { count: 65, minutes: 90 },
    'DVA-C02': { count: 65, minutes: 130 },
    'SOA-C02': { count: 65, minutes: 130 },
    'SAP-C02': { count: 75, minutes: 180 },
    'DOP-C02': { count: 75, minutes: 180 },
    'SCS-C02': { count: 65, minutes: 170 },
    'ANS-C01': { count: 65, minutes: 170 },
    'MLS-C01': { count: 65, minutes: 180 },
    'DEA-C01': { count: 65, minutes: 130 },
    'AIF-C01': { count: 65, minutes: 90 },
  };

export const DEFAULT_EXAM_PRESET = { count: 65, minutes: 130 };

export function examPreset(certificationType: string) {
  return EXAM_PRESETS[certificationType.trim()] ?? DEFAULT_EXAM_PRESET;
}
