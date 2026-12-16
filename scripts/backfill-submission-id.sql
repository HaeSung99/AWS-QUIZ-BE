-- 수동 실행용. 앱 기동이나 배포에서 자동으로 돌리지 않는다.
-- 같은 사용자, 같은 문제집(없으면 빈 문자열), 같은 초(createdAt)를 한 제출로 묶는다.
-- submissionId가 이미 있는 행은 건드리지 않는다.
--
--   mysql -u ... -p aws_quiz < scripts/backfill-submission-id.sql

CREATE TEMPORARY TABLE tmp_submission_backfill (
  userId INT NOT NULL,
  workbookKey VARCHAR(64) NOT NULL,
  createdSecond VARCHAR(19) NOT NULL,
  submissionId VARCHAR(36) NOT NULL,
  PRIMARY KEY (userId, workbookKey, createdSecond)
);

INSERT INTO tmp_submission_backfill (userId, workbookKey, createdSecond, submissionId)
SELECT grouped.userId, grouped.workbookKey, grouped.createdSecond, UUID()
FROM (
  SELECT
    userId,
    IFNULL(workbookId, '') AS workbookKey,
    DATE_FORMAT(createdAt, '%Y-%m-%d %H:%i:%s') AS createdSecond
  FROM question_attempts
  WHERE submissionId IS NULL
  GROUP BY userId, IFNULL(workbookId, ''), DATE_FORMAT(createdAt, '%Y-%m-%d %H:%i:%s')
) grouped;

UPDATE question_attempts qa
INNER JOIN tmp_submission_backfill t
  ON qa.userId = t.userId
 AND IFNULL(qa.workbookId, '') = t.workbookKey
 AND DATE_FORMAT(qa.createdAt, '%Y-%m-%d %H:%i:%s') = t.createdSecond
SET qa.submissionId = t.submissionId
WHERE qa.submissionId IS NULL;

DROP TEMPORARY TABLE tmp_submission_backfill;
