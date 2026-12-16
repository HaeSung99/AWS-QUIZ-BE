export const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** KST 달력의 YYYY-MM-DD */
export function kstDateString(date = new Date()): string {
  return new Date(date.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
}

/** KST 자정 */
export function kstStartOfDay(now = new Date()): Date {
  return new Date(`${kstDateString(now)}T00:00:00.000+09:00`);
}

/** KST 하루의 끝. 오늘 복습 대상은 이 시각까지 포함한다. */
export function kstEndOfDay(now = new Date()): Date {
  return new Date(kstStartOfDay(now).getTime() + 24 * 60 * 60 * 1000 - 1);
}

/** YYYY-MM-DD 문자열에서 그레고리력으로 일수만큼 이전 날짜 */
export function subtractCalendarDaysFromYmd(
  ymd: string,
  deltaDays: number,
): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - deltaDays);
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/**
 * 일별 차트에 포함할 KST 달력 일수(days) 구간의 시작 시각.
 * 오늘(KST) 포함이므로 시작일은 오늘에서 (days - 1)일 전 자정(KST).
 */
export function kstMidnightCalendarInclusiveRangeStart(days: number): Date {
  const safeDays = Math.max(1, days);
  const firstYmd = subtractCalendarDaysFromYmd(kstDateString(), safeDays - 1);
  return new Date(`${firstYmd}T00:00:00+09:00`);
}

/** 당월 포함 최근 months개월 월별 집계용 최소 YYYY-MM (KST 달력) */
export function kstMinYmRolling(months: number): string {
  const [ys, ms] = kstDateString().split('-');
  let y = Number(ys);
  let m = Number(ms) - (months - 1);
  while (m <= 0) {
    m += 12;
    y -= 1;
  }
  return `${y}-${String(m).padStart(2, '0')}`;
}
