import { bucketQuestionAttemptsBySubmission } from './analytics/bucket-attempts';
import { QuestionAttempt } from './analytics/entities/question-attempt.entity';
import { extractClientIp } from './auth/client-ip.util';
import { exposeDevCode } from './auth/dev-code';
import { kstDateString } from './kst';
import { parseObjectId } from './object-id';
import { parseLimit } from './parse-limit';
import { answersMatch } from './quiz/answers';
import { cosineSimilarity } from './vector';
import { NotFoundException, BadRequestException } from '@nestjs/common';

function attempt(
  partial: Partial<QuestionAttempt> & Pick<QuestionAttempt, 'id'>,
): QuestionAttempt {
  return {
    userId: 1,
    workbookId: 'wb',
    certificationType: null,
    questionId: 'q',
    questionCategory: 'iam',
    difficulty: 'easy',
    selectedAnswer: 'A',
    correctAnswer: 'B',
    isCorrect: false,
    submissionId: null,
    mode: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    ...partial,
  };
}

describe('simplify helpers', () => {
  it('코사인 유사도는 같은 벡터에서 1이다', () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosineSimilarity([], [1])).toBe(0);
  });

  it('정답 비교는 앞뒤 공백만 무시한다', () => {
    expect(answersMatch('  A ', 'A')).toBe(true);
    expect(answersMatch('a', 'A')).toBe(false);
    expect(answersMatch(null, 'A')).toBe(false);
  });

  it('devCode는 development이고 메일을 못 보냈을 때만 연다', () => {
    expect(exposeDevCode('development', false)).toBe(true);
    expect(exposeDevCode('development', true)).toBe(false);
    expect(exposeDevCode('production', false)).toBe(false);
    expect(exposeDevCode('', false)).toBe(false);
  });

  it('X-Real-IP를 읽고 X-Forwarded-For는 무시한다', () => {
    const req = {
      headers: {
        'x-real-ip': '203.0.113.5',
        'x-forwarded-for': '198.51.100.9, 203.0.113.5',
      },
      socket: { remoteAddress: '10.0.0.1' },
    } as unknown as Parameters<typeof extractClientIp>[0];
    expect(extractClientIp(req)).toBe('203.0.113.5');
  });

  it('잘못된 ObjectId는 404다', () => {
    expect(() =>
      parseObjectId('not-an-id', '문제집을 찾을 수 없습니다.'),
    ).toThrow(NotFoundException);
    expect(parseObjectId('507f1f77bcf86cd799439011', '없음').toString()).toBe(
      '507f1f77bcf86cd799439011',
    );
  });

  it('limit이 정수가 아니면 400이다', () => {
    expect(parseLimit(undefined, 20, 50)).toBe(20);
    expect(parseLimit('3', 20, 50)).toBe(3);
    expect(parseLimit('80', 20, 50)).toBe(50);
    expect(() => parseLimit('abc', 20, 50)).toThrow(BadRequestException);
  });

  it('submissionId가 있으면 한 회차로 묶고, 없으면 초 단위로 나눈다', () => {
    const sameInstant = new Date('2026-01-01T00:00:01.000Z');
    const rows = [
      attempt({ id: 1, submissionId: null, createdAt: sameInstant }),
      attempt({ id: 2, submissionId: null, createdAt: sameInstant }),
      attempt({
        id: 3,
        submissionId: 'sub-b',
        createdAt: new Date('2026-01-01T00:00:03.000Z'),
      }),
      attempt({
        id: 4,
        submissionId: 'sub-a',
        createdAt: new Date('2026-01-01T00:00:02.000Z'),
      }),
      attempt({
        id: 5,
        submissionId: 'sub-a',
        createdAt: new Date('2026-01-01T00:00:09.000Z'),
      }),
    ];
    const buckets = bucketQuestionAttemptsBySubmission(rows);
    expect(buckets).toHaveLength(3);
    expect(buckets[0].map((row) => row.id)).toEqual([1, 2]);
    expect(buckets[1].map((row) => row.id)).toEqual([3]);
    expect(buckets[2].map((row) => row.id)).toEqual([4, 5]);
  });

  it('KST 날짜 문자열은 YYYY-MM-DD다', () => {
    expect(kstDateString(new Date('2026-01-01T15:00:00.000Z'))).toBe(
      '2026-01-02',
    );
  });
});
