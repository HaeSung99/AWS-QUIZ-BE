import { BadRequestException } from '@nestjs/common';
import { kstDateString, subtractCalendarDaysFromYmd } from '../kst';

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function parseStudyMonth(
  raw: string | undefined,
  now = new Date(),
): string {
  if (raw === undefined || raw.trim() === '') {
    return kstDateString(now).slice(0, 7);
  }
  const month = raw.trim();
  if (!MONTH_RE.test(month)) {
    throw new BadRequestException('month는 YYYY-MM 형식이어야 합니다.');
  }
  return month;
}

export function kstMonthBounds(month: string): { start: string; end: string } {
  const year = Number(month.slice(0, 4));
  const monthNumber = Number(month.slice(5, 7));
  const nextYear = monthNumber === 12 ? year + 1 : year;
  const nextMonth = monthNumber === 12 ? 1 : monthNumber + 1;
  return {
    start: `${month}-01 00:00:00`,
    end: `${nextYear}-${String(nextMonth).padStart(2, '0')}-01 00:00:00`,
  };
}

export function nextKstDate(ymd: string): string {
  return subtractCalendarDaysFromYmd(ymd, -1);
}

/** 16:00 UTC는 KST로 다음 날 01:00이다. */
export function bucketAttemptsByKstDay(instants: Date[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const instant of instants) {
    const key = kstDateString(instant);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export function currentStreak(
  activeDates: Set<string>,
  now = new Date(),
): number {
  const today = kstDateString(now);
  const yesterday = subtractCalendarDaysFromYmd(today, 1);
  let cursor = activeDates.has(today)
    ? today
    : activeDates.has(yesterday)
      ? yesterday
      : null;
  if (!cursor) return 0;
  let streak = 0;
  while (activeDates.has(cursor)) {
    streak += 1;
    cursor = subtractCalendarDaysFromYmd(cursor, 1);
  }
  return streak;
}

export function buildStudyCalendar(input: {
  month: string;
  dayCounts: Array<{ date: string; count: number }>;
  activeDates: string[];
  now?: Date;
}) {
  const days = input.dayCounts
    .filter((row) => row.date.startsWith(`${input.month}-`) && row.count > 0)
    .map((row) => ({ date: row.date, count: row.count }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const totalCount = days.reduce((sum, row) => sum + row.count, 0);
  return {
    month: input.month,
    days,
    totalCount,
    activeDays: days.length,
    currentStreak: currentStreak(new Set(input.activeDates), input.now),
  };
}
