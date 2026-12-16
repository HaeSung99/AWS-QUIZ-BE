import { QuestionAttempt } from './entities/question-attempt.entity';

function bucketLegacyByTimestamp(
  attempts: QuestionAttempt[],
): QuestionAttempt[][] {
  const buckets: QuestionAttempt[][] = [];
  let current: QuestionAttempt[] = [];
  let lastTs: number | undefined;
  for (const row of attempts) {
    const ts = row.createdAt?.getTime() ?? 0;
    if (current.length > 0 && lastTs !== undefined && ts !== lastTs) {
      buckets.push(current);
      current = [];
    }
    current.push(row);
    lastTs = ts;
  }
  if (current.length > 0) buckets.push(current);
  return buckets;
}

/**
 * submissionId가 있으면 그 값으로 한 회차.
 * 없는 기존 행은 예전처럼 id 순에서 createdAt이 바뀌는 지점으로 나눈다.
 */
export function bucketQuestionAttemptsBySubmission(
  attempts: QuestionAttempt[],
): QuestionAttempt[][] {
  const sorted = [...attempts].sort((a, b) => a.id - b.id);
  const legacy: QuestionAttempt[] = [];
  const bySubmission = new Map<string, QuestionAttempt[]>();

  for (const row of sorted) {
    if (row.submissionId) {
      const list = bySubmission.get(row.submissionId) ?? [];
      list.push(row);
      bySubmission.set(row.submissionId, list);
    } else {
      legacy.push(row);
    }
  }

  const tagged = [
    ...bucketLegacyByTimestamp(legacy).map((rows) => ({
      firstId: rows[0]?.id ?? 0,
      rows,
    })),
    ...[...bySubmission.values()].map((rows) => ({
      firstId: rows[0]?.id ?? 0,
      rows,
    })),
  ];
  tagged.sort((a, b) => a.firstId - b.firstId);
  return tagged.map((group) => group.rows);
}
