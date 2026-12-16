/**
 * 메일 발송 로그의 createdAt 은 세션 timezone(+09:00) 벽시계다.
 * JS Date 를 넘기면 그 벽시계보다 9시간 앞으로 비교되어 제한이 항상 비게 된다.
 * 하루 경계는 UTC를 KST 날짜로 바꾼 자정이다. 타임존 테이블이 없으면 CURDATE()로 떨어진다.
 */
export const EMAIL_SEND_LIMIT_SQL = {
  hourly: 'log.createdAt > NOW(6) - INTERVAL 1 HOUR',
  daily: `log.createdAt >= COALESCE(CAST(DATE(CONVERT_TZ(UTC_TIMESTAMP(6), '+00:00', '+09:00')) AS DATETIME), CURDATE())`,
} as const;
