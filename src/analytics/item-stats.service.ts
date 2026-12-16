import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { parseStoredAnswer } from '../quiz/answers';
import { QuestionAttempt } from './entities/question-attempt.entity';
import { QuestionReport } from '../reports/question-report.entity';

export type ItemStat = {
  attemptCount: number;
  correctCount: number;
  accuracy: number | null;
  topWrongChoice: string | string[] | null;
  openReportCount: number;
};

const EMPTY: ItemStat = {
  attemptCount: 0,
  correctCount: 0,
  accuracy: null,
  topWrongChoice: null,
  openReportCount: 0,
};

@Injectable()
export class ItemStatsService {
  constructor(
    @InjectRepository(QuestionAttempt)
    private readonly attempts: Repository<QuestionAttempt>,
    @InjectRepository(QuestionReport)
    private readonly reports: Repository<QuestionReport>,
  ) {}

  async forQuestions(questionIds: string[]): Promise<Map<string, ItemStat>> {
    const stats = new Map<string, ItemStat>();
    for (const id of questionIds) stats.set(id, { ...EMPTY });
    if (questionIds.length === 0) return stats;

    const totals = await this.attempts
      .createQueryBuilder('qa')
      .innerJoin('users', 'user', 'user.id = qa.userId')
      .select('qa.questionId', 'questionId')
      .addSelect('COUNT(*)', 'total')
      .addSelect(
        'SUM(CASE WHEN qa.isCorrect = true THEN 1 ELSE 0 END)',
        'correct',
      )
      .where('qa.questionId IN (:...questionIds)', { questionIds })
      .andWhere('user.role = :role', { role: 'user' })
      .groupBy('qa.questionId')
      .getRawMany<{
        questionId: string;
        total: string;
        correct: string | null;
      }>();

    for (const row of totals) {
      const attemptCount = Number(row.total);
      const correctCount = Number(row.correct ?? 0);
      const current = stats.get(row.questionId) ?? { ...EMPTY };
      current.attemptCount = attemptCount;
      current.correctCount = correctCount;
      current.accuracy =
        attemptCount > 0
          ? Number(((correctCount / attemptCount) * 100).toFixed(1))
          : null;
      stats.set(row.questionId, current);
    }

    const wrongs = await this.attempts
      .createQueryBuilder('qa')
      .innerJoin('users', 'user', 'user.id = qa.userId')
      .select('qa.questionId', 'questionId')
      .addSelect('qa.selectedAnswer', 'selectedAnswer')
      .addSelect('COUNT(*)', 'total')
      .where('qa.questionId IN (:...questionIds)', { questionIds })
      .andWhere('qa.isCorrect = false')
      .andWhere('user.role = :role', { role: 'user' })
      .andWhere('qa.selectedAnswer IS NOT NULL')
      .groupBy('qa.questionId')
      .addGroupBy('qa.selectedAnswer')
      .getRawMany<{
        questionId: string;
        selectedAnswer: string | null;
        total: string;
      }>();

    const best = new Map<string, { count: number; value: string }>();
    for (const row of wrongs) {
      if (!row.selectedAnswer) continue;
      const count = Number(row.total);
      const current = best.get(row.questionId);
      if (!current || count > current.count) {
        best.set(row.questionId, { count, value: row.selectedAnswer });
      }
    }
    for (const [questionId, row] of best) {
      const current = stats.get(questionId);
      if (!current) continue;
      current.topWrongChoice = parseStoredAnswer(row.value);
    }

    const openReports = await this.reports
      .createQueryBuilder('report')
      .select('report.questionId', 'questionId')
      .addSelect('COUNT(*)', 'total')
      .where('report.questionId IN (:...questionIds)', { questionIds })
      .andWhere('report.status = :status', { status: 'open' })
      .groupBy('report.questionId')
      .getRawMany<{ questionId: string; total: string }>();
    for (const row of openReports) {
      const current = stats.get(row.questionId);
      if (!current) continue;
      current.openReportCount = Number(row.total);
    }

    return stats;
  }
}

export function filterItemStats<T extends { id: string }>(
  items: T[],
  stats: Map<string, ItemStat>,
  filter?: { accuracy?: 'low' | 'high'; minAttempts?: number },
): T[] {
  if (!filter?.accuracy) return items;
  const minAttempts = filter.minAttempts ?? 5;
  const matched = items.filter((item) => {
    const stat = stats.get(item.id);
    if (!stat || stat.attemptCount < minAttempts || stat.accuracy == null) {
      return false;
    }
    return filter.accuracy === 'low'
      ? stat.accuracy <= 40
      : stat.accuracy >= 90;
  });
  matched.sort((a, b) => {
    const left = stats.get(a.id)?.accuracy ?? 0;
    const right = stats.get(b.id)?.accuracy ?? 0;
    return filter.accuracy === 'low' ? left - right : right - left;
  });
  return matched;
}
