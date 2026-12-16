import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { Model, Types } from 'mongoose';
import { IsNull, Not, Repository } from 'typeorm';
import {
  QuestionItem,
  QuestionItemDocument,
} from '../admin/schemas/question-item.schema';
import { Question, QuestionDocument } from '../admin/schemas/question.schema';
import { RecordWorkbookAttemptDto } from '../auth/dto/record-workbook-attempt.dto';
import { gradePublishedAnswers } from '../quiz/grade-questions';
import { parseStoredAnswer, serializeStoredAnswer } from '../quiz/answers';
import { kstDateString } from '../kst';
import { ReviewService } from '../review/review.service';
import {
  buildStudyCalendar,
  kstMonthBounds,
  nextKstDate,
  parseStudyMonth,
} from './study-calendar';
import { bucketQuestionAttemptsBySubmission } from './bucket-attempts';
import { QuestionAttempt } from './entities/question-attempt.entity';
import { WorkbookAttempt } from './entities/workbook-attempt.entity';

@Injectable()
export class AttemptsService {
  constructor(
    @InjectRepository(WorkbookAttempt)
    private readonly workbookAttemptRepository: Repository<WorkbookAttempt>,
    @InjectRepository(QuestionAttempt)
    private readonly questionAttemptRepository: Repository<QuestionAttempt>,
    @InjectModel(Question.name)
    private readonly questionModel: Model<QuestionDocument>,
    @InjectModel(QuestionItem.name)
    private readonly questionItemModel: Model<QuestionItemDocument>,
    private readonly reviews: ReviewService,
  ) {}

  /**
   * 서버가 정답을 찾아 채점하고, 일반 사용자만 submissionId와 함께 저장한다.
   * admin 제출은 채점 결과만 돌려주고 통계 테이블에는 쓰지 않는다.
   * 문제집 정답률은 최초 제출 1건만 유지한다.
   */
  async recordWorkbookAttempt(
    userId: number,
    role: 'user' | 'admin',
    dto: RecordWorkbookAttemptDto,
  ) {
    const outcome = await gradePublishedAnswers(
      this.questionItemModel,
      this.questionModel,
      dto.answers,
    );
    const body = {
      total: outcome.total,
      correctCount: outcome.correctCount,
      results: outcome.results,
    };

    if (role === 'admin') {
      return { ...body, submissionId: null, statsExcluded: true as const };
    }

    const submissionId = randomUUID();
    const workbookId = dto.workbookId?.trim() || null;
    const mode = dto.mode?.trim().slice(0, 20) || null;
    const questionAttempts = outcome.graded.map((item) =>
      this.questionAttemptRepository.create({
        userId,
        workbookId,
        certificationType: item.certificationType,
        questionId: item.questionId,
        questionCategory: item.questionCategory,
        difficulty: item.difficulty,
        selectedAnswer: serializeStoredAnswer(item.selected),
        correctAnswer: serializeStoredAnswer(item.correctAnswer) ?? '',
        isCorrect: item.isCorrect,
        submissionId,
        mode,
      }),
    );
    if (questionAttempts.length > 0) {
      await this.questionAttemptRepository.save(questionAttempts);
    }
    await this.reviews.applyResults(
      userId,
      outcome.graded.map((item) => ({
        questionId: item.questionId,
        isCorrect: item.isCorrect,
      })),
    );

    if (workbookId && mode !== 'exam') {
      const existing = await this.workbookAttemptRepository.findOne({
        where: { userId, workbookId },
      });
      if (!existing) {
        await this.workbookAttemptRepository.save(
          this.workbookAttemptRepository.create({
            userId,
            workbookId,
            correctCount: outcome.correctCount,
            totalCount: outcome.total,
          }),
        );
      }
    }

    return { ...body, submissionId };
  }

  async getMyLearningStats(userId: number) {
    const overallAgg = await this.questionAttemptRepository
      .createQueryBuilder('qa')
      .select('COUNT(*)', 'total')
      .addSelect(
        `SUM(CASE WHEN qa.isCorrect = true THEN 1 ELSE 0 END)`,
        'correct',
      )
      .where('qa.userId = :userId', { userId })
      .getRawOne<{ total: string; correct: string | null }>();

    const totalQuestions = Number(overallAgg?.total ?? 0);
    const overallCorrect = Number(overallAgg?.correct ?? 0);
    const overallAccuracy =
      totalQuestions > 0
        ? Number(((overallCorrect / totalQuestions) * 100).toFixed(1))
        : null;

    const workbookRows = await this.workbookAttemptRepository.find({
      where: { userId },
      order: { workbookId: 'ASC' },
    });

    const workbookIds = workbookRows
      .map((row) => row.workbookId)
      .filter((id) => /^[a-f0-9]{24}$/.test(id));
    const workbookQuestionTitles = workbookIds.length
      ? await this.questionModel
          .find({
            _id: { $in: workbookIds.map((id) => new Types.ObjectId(id)) },
          })
          .select({ _id: 1, title: 1 })
          .lean()
          .exec()
      : [];
    const titleMap = new Map(
      workbookQuestionTitles.map((question) => [
        String(question._id),
        question.title,
      ]),
    );

    const sessionShells = await this.questionAttemptRepository.find({
      where: [
        { userId, workbookId: Not(IsNull()), mode: IsNull() },
        { userId, workbookId: Not(IsNull()), mode: Not('exam') },
      ],
      select: {
        id: true,
        workbookId: true,
        createdAt: true,
        submissionId: true,
      },
      order: { id: 'ASC' },
    });
    const byWorkbookSessions = new Map<string, QuestionAttempt[]>();
    for (const shell of sessionShells) {
      const wid = shell.workbookId!;
      const list = byWorkbookSessions.get(wid) ?? [];
      list.push(shell);
      byWorkbookSessions.set(wid, list);
    }
    const sessionCountMap = new Map<string, number>();
    for (const [wid, list] of byWorkbookSessions) {
      sessionCountMap.set(wid, bucketQuestionAttemptsBySubmission(list).length);
    }

    const workbooks = workbookRows.map((row) => {
      const pct =
        row.totalCount > 0
          ? Number(((row.correctCount / row.totalCount) * 100).toFixed(1))
          : 0;
      return {
        workbookId: row.workbookId,
        title: titleMap.get(row.workbookId) ?? row.workbookId,
        accuracy: pct,
        correctCount: row.correctCount,
        totalCount: row.totalCount,
        sessionCount: sessionCountMap.get(row.workbookId) ?? 0,
      };
    });

    return {
      overall: {
        totalCount: totalQuestions,
        correctCount: overallCorrect,
        accuracy: overallAccuracy === null ? null : overallAccuracy,
      },
      workbooks,
    };
  }

  async getWorkbookReviewSessions(userId: number, workbookId: string) {
    const trimmed = workbookId.trim();
    if (!trimmed) return { workbookId: '', title: '', sessions: [] };

    const attempts = await this.questionAttemptRepository.find({
      where: [
        { userId, workbookId: trimmed, mode: IsNull() },
        { userId, workbookId: trimmed, mode: Not('exam') },
      ],
      order: { id: 'ASC' },
    });
    if (attempts.length === 0) {
      return { workbookId: trimmed, title: '', sessions: [] };
    }

    let workbookTitle = '';
    if (/^[a-f0-9]{24}$/.test(trimmed)) {
      const workbookDoc = await this.questionModel
        .findById(trimmed)
        .select({ title: 1 })
        .lean()
        .exec();
      if (
        workbookDoc &&
        typeof (workbookDoc as { title?: string }).title === 'string'
      ) {
        workbookTitle = (workbookDoc as { title: string }).title;
      }
    }

    const buckets = bucketQuestionAttemptsBySubmission(attempts);
    const allQuestionIds = [
      ...new Set(attempts.map((attempt) => attempt.questionId).filter(Boolean)),
    ];
    const objectIds = allQuestionIds
      .filter((id) => /^[a-f0-9]{24}$/.test(id))
      .map((id) => new Types.ObjectId(id));
    const mongoItems =
      objectIds.length > 0
        ? await this.questionItemModel
            .find({ _id: { $in: objectIds } })
            .select({
              questionDescription: 1,
              choices: 1,
              questionNumber: 1,
              difficulty: 1,
              questionCategory: 1,
              explanation: 1,
              hint: 1,
            })
            .lean()
            .exec()
        : [];
    const itemMap = new Map(
      mongoItems.map((doc) => {
        const row = doc as {
          _id: Types.ObjectId;
          questionDescription?: string;
          choices?: string[];
          questionNumber?: number;
          difficulty?: string;
          questionCategory?: string;
          explanation?: string;
          hint?: string;
        };
        return [
          String(row._id),
          {
            questionNumber: row.questionNumber ?? 0,
            questionDescription: row.questionDescription ?? '',
            choices: Array.isArray(row.choices) ? row.choices : [],
            difficulty: row.difficulty ?? '',
            questionCategory: row.questionCategory ?? '',
            explanation: row.explanation?.trim() || row.hint?.trim() || '',
          },
        ] as const;
      }),
    );

    const sessions = buckets.map((batch) => {
      const submittedAt =
        batch[0]?.createdAt?.toISOString() ?? new Date().toISOString();
      let correctCt = 0;
      const items = batch.map((attempt) => {
        const meta = itemMap.get(attempt.questionId) ?? null;
        if (attempt.isCorrect) correctCt += 1;
        return {
          questionId: attempt.questionId,
          questionNumber: meta?.questionNumber ?? 0,
          questionDescription: meta?.questionDescription ?? '',
          choices: meta?.choices ?? [],
          difficulty: meta?.difficulty ?? attempt.difficulty,
          questionCategory: meta?.questionCategory ?? attempt.questionCategory,
          selectedAnswer: parseStoredAnswer(attempt.selectedAnswer),
          correctAnswer: parseStoredAnswer(attempt.correctAnswer),
          isCorrect: attempt.isCorrect,
          explanation: meta?.explanation ?? '',
        };
      });
      const totalCount = batch.length;
      const accuracy =
        totalCount > 0
          ? Number(((correctCt / totalCount) * 100).toFixed(1))
          : 0;
      return {
        submittedAt,
        accuracy,
        correctCount: correctCt,
        totalCount,
        items,
      };
    });

    return { workbookId: trimmed, title: workbookTitle, sessions };
  }

  async getPersonalWeakCategories(userId: number, limit = 5) {
    return this.weakCategories(limit, userId);
  }

  async getGlobalWeakCategories(limit = 5) {
    return this.weakCategories(limit);
  }

  private async weakCategories(limit: number, userId?: number) {
    const query = this.questionAttemptRepository
      .createQueryBuilder('qa')
      .select('qa.questionCategory', 'category')
      .addSelect('COUNT(*)', 'total')
      .addSelect(
        'SUM(CASE WHEN qa.isCorrect = false THEN 1 ELSE 0 END)',
        'wrong',
      )
      .addSelect(
        '(SUM(CASE WHEN qa.isCorrect = false THEN 1 ELSE 0 END) / COUNT(*))',
        'wrongRate',
      )
      .groupBy('qa.questionCategory')
      .orderBy('wrongRate', 'DESC')
      .addOrderBy('wrong', 'DESC')
      .addOrderBy('total', 'DESC')
      .limit(limit);

    if (userId !== undefined) {
      query.where('qa.userId = :userId', { userId });
    }

    const rows = await query.getRawMany<{
      category: string;
      total: string;
      wrong: string | null;
    }>();

    return rows.map((row) => {
      const total = Number(row.total);
      const wrong = Number(row.wrong ?? 0);
      const correct = total - wrong;
      const wrongRate =
        total > 0 ? Number(((wrong / total) * 100).toFixed(1)) : 0;
      return {
        category: row.category,
        totalCount: total,
        correctCount: correct,
        wrongCount: wrong,
        wrongRate,
      };
    });
  }

  async getStudyCalendar(userId: number, monthRaw?: string, now = new Date()) {
    const month = parseStudyMonth(monthRaw, now);
    const bounds = kstMonthBounds(month);
    const today = kstDateString(now);
    const tomorrow = nextKstDate(today);
    const counts = await this.questionAttemptRepository
      .createQueryBuilder('qa')
      .select("DATE_FORMAT(qa.createdAt, '%Y-%m-%d')", 'day')
      .addSelect('COUNT(*)', 'count')
      .where('qa.userId = :userId', { userId })
      .andWhere('qa.createdAt >= :start AND qa.createdAt < :end', bounds)
      .groupBy("DATE_FORMAT(qa.createdAt, '%Y-%m-%d')")
      .orderBy("DATE_FORMAT(qa.createdAt, '%Y-%m-%d')", 'ASC')
      .getRawMany<{ day: string; count: string }>();
    const active = await this.questionAttemptRepository
      .createQueryBuilder('qa')
      .select("DATE_FORMAT(qa.createdAt, '%Y-%m-%d')", 'day')
      .where('qa.userId = :userId', { userId })
      .andWhere('qa.createdAt < :tomorrow', {
        tomorrow: `${tomorrow} 00:00:00`,
      })
      .distinct(true)
      .getRawMany<{ day: string }>();
    return buildStudyCalendar({
      month,
      now,
      dayCounts: counts.map((row) => ({
        date: row.day,
        count: Number(row.count),
      })),
      activeDates: active.map((row) => row.day),
    });
  }
}
