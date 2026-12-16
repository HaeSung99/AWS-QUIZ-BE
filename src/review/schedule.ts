/** 오답 1일 → 연속 정답 3, 7, 14, 30일 → 30일 단계에서 맞히면 졸업. 다시 틀리면 1일. */
export const REVIEW_LADDER_DAYS = [1, 3, 7, 14, 30] as const;

export type ScheduleState = {
  intervalDays: number;
  graduated: boolean;
  nextReviewAt: Date | null;
};

export function addDays(from: Date, days: number): Date {
  return new Date(from.getTime() + days * 24 * 60 * 60 * 1000);
}

/**
 * 일정이 없고 맞힌 경우에는 null (복습 일정을 만들지 않는다).
 * 그 외에는 다음 상태를 반환한다.
 */
export function nextReviewState(
  current: ScheduleState | null,
  isCorrect: boolean,
  now: Date,
): ScheduleState | null {
  if (!isCorrect) {
    return {
      intervalDays: 1,
      graduated: false,
      nextReviewAt: addDays(now, 1),
    };
  }
  if (!current || current.graduated) return current;

  if (current.intervalDays >= 30) {
    return {
      intervalDays: 30,
      graduated: true,
      nextReviewAt: null,
    };
  }

  const index = REVIEW_LADDER_DAYS.indexOf(
    current.intervalDays as (typeof REVIEW_LADDER_DAYS)[number],
  );
  const upcoming =
    index >= 0 ? (REVIEW_LADDER_DAYS[index + 1] ?? 30) : REVIEW_LADDER_DAYS[0];
  return {
    intervalDays: upcoming,
    graduated: false,
    nextReviewAt: addDays(now, upcoming),
  };
}
