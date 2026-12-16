-- 수동 실행 전용. 앱 기동이나 배포에서 돌리지 않는다.
-- 기존 오답이 있는 사용자·문항을 1일 뒤 복습으로 넣는다.
-- 이미 일정이 있는 쌍은 그대로 둔다.
--
--   mysql ... aws_quiz < scripts/backfill-review-schedules.sql

INSERT INTO review_schedules
  (userId, questionId, intervalDays, nextReviewAt, graduated, createdAt, updatedAt)
SELECT
  attempt.userId,
  attempt.questionId,
  1,
  DATE_ADD(MAX(attempt.createdAt), INTERVAL 1 DAY),
  0,
  NOW(6),
  NOW(6)
FROM question_attempts attempt
WHERE attempt.isCorrect = 0
GROUP BY attempt.userId, attempt.questionId
ON DUPLICATE KEY UPDATE questionId = review_schedules.questionId;
