import { embeddingPending } from './quiz/embedding-pending';
import {
  answerCount,
  answerList,
  answersMatch,
  parseStoredAnswer,
  serializeStoredAnswer,
} from './quiz/answers';
import { EMAIL_SEND_LIMIT_SQL } from './auth/email-limit';
import { weaknessCacheDecision } from './analytics/weakness-cache';
import { domainScores, scaledScore } from './exam/score';
import { nextReviewState } from './review/schedule';

function publicItem(answer: string | string[]) {
  return {
    id: 'item',
    questionDescription: '예시',
    choices: ['가', '나'],
    hint: '힌트',
    answerCount: answerCount(answer),
  };
}

describe('기능 헬퍼', () => {
  it('임베딩이 실패해도 저장 결과는 경고만 남긴다', async () => {
    await expect(embeddingPending(() => Promise.resolve())).resolves.toBe(
      false,
    );
    await expect(
      embeddingPending(() => Promise.reject(new Error('OPENAI_API_KEY'))),
    ).resolves.toBe(true);
  });

  it('메일 제한은 MySQL 시계와 KST 자정을 쓴다', () => {
    expect(EMAIL_SEND_LIMIT_SQL.hourly).toContain('NOW(6)');
    expect(EMAIL_SEND_LIMIT_SQL.hourly).toContain('INTERVAL 1 HOUR');
    expect(EMAIL_SEND_LIMIT_SQL.daily).toContain("'+09:00'");
    expect(EMAIL_SEND_LIMIT_SQL.daily).toContain('CURDATE()');
    expect(EMAIL_SEND_LIMIT_SQL.daily).not.toContain('MoreThan');
  });

  it('복수 정답은 집합이 같을 때만 맞고, 문자열 하나도 배열로 읽는다', () => {
    expect(answersMatch('  파랑 ', '파랑')).toBe(true);
    expect(answersMatch('파랑', ['파랑'])).toBe(true);
    expect(answersMatch(['노랑', '파랑'], ['파랑', '노랑'])).toBe(true);
    expect(answersMatch(['파랑'], ['파랑', '노랑'])).toBe(false);
    expect(answersMatch(['파랑', '검정'], ['파랑', '노랑'])).toBe(false);
    expect(answersMatch(null, '파랑')).toBe(false);
    expect(answerList('파랑')).toEqual(['파랑']);
    expect(serializeStoredAnswer('파랑')).toBe('파랑');
    expect(serializeStoredAnswer(['파랑', '노랑'])).toBe('["파랑","노랑"]');
    expect(parseStoredAnswer('파랑')).toBe('파랑');
    expect(parseStoredAnswer('["파랑","노랑"]')).toEqual(['파랑', '노랑']);
  });

  it('모의고사 도메인 점수는 유형별로 묶고 1000점 환산은 정답 비율이다', () => {
    expect(
      domainScores([
        { questionCategory: '네트워크', isCorrect: true },
        { questionCategory: '네트워크', isCorrect: false },
        { questionCategory: '저장', isCorrect: true },
      ]),
    ).toEqual([
      { category: '네트워크', total: 2, correctCount: 1, accuracy: 50 },
      { category: '저장', total: 1, correctCount: 1, accuracy: 100 },
    ]);
    expect(scaledScore(1, 2)).toBe(500);
    expect(scaledScore(0, 0)).toBe(0);
  });

  it('복습 간격은 오답 1일, 연속 정답 3·7·14·30일 뒤 졸업한다', () => {
    const now = new Date('2026-01-01T00:00:00.000Z');
    const wrong = nextReviewState(null, false, now);
    expect(wrong).toMatchObject({ intervalDays: 1, graduated: false });
    expect(wrong?.nextReviewAt?.toISOString()).toBe('2026-01-02T00:00:00.000Z');

    const day3 = nextReviewState(wrong, true, now);
    expect(day3?.intervalDays).toBe(3);
    const day7 = nextReviewState(day3, true, now);
    expect(day7?.intervalDays).toBe(7);
    const day14 = nextReviewState(day7, true, now);
    expect(day14?.intervalDays).toBe(14);
    const day30 = nextReviewState(day14, true, now);
    expect(day30?.intervalDays).toBe(30);
    const done = nextReviewState(day30, true, now);
    expect(done).toMatchObject({ graduated: true, nextReviewAt: null });

    const reset = nextReviewState(day14, false, now);
    expect(reset?.intervalDays).toBe(1);
    expect(nextReviewState(null, true, now)).toBeNull();
  });

  it('약점 코멘트는 해시가 같을 때 유지하고 재생성은 3회에서 멈춘다', () => {
    expect(
      weaknessCacheDecision({
        cachedHash: null,
        nextHash: 'a',
        regenerationCount: 0,
      }),
    ).toBe('create');
    expect(
      weaknessCacheDecision({
        cachedHash: 'a',
        nextHash: 'a',
        regenerationCount: 2,
      }),
    ).toBe('use');
    expect(
      weaknessCacheDecision({
        cachedHash: 'a',
        nextHash: 'b',
        regenerationCount: 2,
      }),
    ).toBe('regenerate');
    expect(
      weaknessCacheDecision({
        cachedHash: 'a',
        nextHash: 'b',
        regenerationCount: 3,
      }),
    ).toBe('limit');
  });

  it('공개 문항 모양에는 정답과 해설이 없고 고를 개수만 있다', () => {
    const item = publicItem(['파랑', '노랑']);
    expect(item.answerCount).toBe(2);
    expect(item).not.toHaveProperty('answer');
    expect(item).not.toHaveProperty('explanation');
    expect(answerCount('파랑')).toBe(1);
  });
});
