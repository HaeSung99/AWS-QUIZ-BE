import { BadRequestException } from '@nestjs/common';
import { kstDateString } from './kst';
import {
  bucketAttemptsByKstDay,
  buildStudyCalendar,
  currentStreak,
  parseStudyMonth,
} from './analytics/study-calendar';

describe('학습 달력', () => {
  const now = new Date('2026-12-16T03:00:00.000Z');

  it('16:00 UTC는 KST 다음 날로 센다', () => {
    const instant = new Date('2026-12-16T16:00:00.000Z');
    expect(kstDateString(instant)).toBe('2026-12-17');
    const counts = bucketAttemptsByKstDay([
      instant,
      new Date('2026-12-16T14:59:00.000Z'),
    ]);
    expect(counts.get('2026-12-17')).toBe(1);
    expect(counts.get('2026-12-16')).toBe(1);

    const calendar = buildStudyCalendar({
      month: '2026-12',
      now,
      dayCounts: [...counts.entries()].map(([date, count]) => ({
        date,
        count,
      })),
      activeDates: ['2026-12-16', '2026-12-17'],
    });
    expect(calendar.days).toEqual([
      { date: '2026-12-16', count: 1 },
      { date: '2026-12-17', count: 1 },
    ]);
    expect(calendar.totalCount).toBe(2);
    expect(calendar.activeDays).toBe(2);
  });

  it('연속 학습은 오늘 또는 어제에서 끝난다', () => {
    expect(currentStreak(new Set(['2026-12-15', '2026-12-16']), now)).toBe(2);
    expect(currentStreak(new Set(['2026-12-14', '2026-12-15']), now)).toBe(2);
    expect(currentStreak(new Set(['2026-12-14']), now)).toBe(0);
    expect(currentStreak(new Set(['2026-12-14', '2026-12-16']), now)).toBe(1);

    const calendar = buildStudyCalendar({
      month: '2026-12',
      now,
      dayCounts: [{ date: '2026-12-16', count: 5 }],
      activeDates: ['2026-12-15', '2026-12-16'],
    });
    expect(calendar.currentStreak).toBe(2);
    expect(calendar.totalCount).toBe(5);
    expect(calendar.activeDays).toBe(1);
  });

  it('month가 없거나 잘못되면 이번 달 또는 400이다', () => {
    expect(parseStudyMonth(undefined, now)).toBe('2026-12');
    expect(parseStudyMonth('  ', now)).toBe('2026-12');
    expect(parseStudyMonth('2026-01', now)).toBe('2026-01');
    expect(() => parseStudyMonth('2026-13', now)).toThrow(BadRequestException);
    try {
      parseStudyMonth('2026-00', now);
    } catch (error) {
      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).getStatus()).toBe(400);
    }
  });
});
