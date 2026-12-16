import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { Model, Types } from 'mongoose';
import { Repository } from 'typeorm';
import {
  QuestionItem,
  QuestionItemDocument,
} from '../admin/schemas/question-item.schema';
import { Question, QuestionDocument } from '../admin/schemas/question.schema';
import { QuestionAttempt } from '../analytics/entities/question-attempt.entity';
import { loadCompletePublishedItems } from '../content/published-workbooks';
import { answerCount } from '../quiz/answers';
import { QuizAnswerDto } from '../quiz/answer.dto';
import { gradePublishedAnswers } from '../quiz/grade-questions';
import { serializeStoredAnswer } from '../quiz/answers';
import { ReviewService } from '../review/review.service';
import { ExamSession } from './exam-session.entity';
import {
  SCALED_SCORE_MAX,
  SCALED_SCORE_NOTE,
  domainScores,
  examPreset,
  scaledScore,
} from './score';

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const current = copy[i];
    copy[i] = copy[j];
    copy[j] = current;
  }
  return copy;
}

@Injectable()
export class ExamService {
  constructor(
    @InjectRepository(ExamSession)
    private readonly sessions: Repository<ExamSession>,
    @InjectRepository(QuestionAttempt)
    private readonly questionAttempts: Repository<QuestionAttempt>,
    @InjectModel(Question.name)
    private readonly questionModel: Model<QuestionDocument>,
    @InjectModel(QuestionItem.name)
    private readonly questionItemModel: Model<QuestionItemDocument>,
    private readonly reviews: ReviewService,
  ) {}

  async start(userId: number, certificationType: string) {
    const cert = certificationType.trim();
    if (!cert) {
      throw new BadRequestException('자격증을 입력해 주세요.');
    }
    const existing = await this.sessions.findOne({
      where: { userId, certificationType: cert, status: 'in_progress' },
      order: { startedAt: 'DESC' },
    });
    if (existing) return this.toInProgress(existing);

    const preset = examPreset(cert);
    const { items } = await loadCompletePublishedItems(
      this.questionModel,
      this.questionItemModel,
      cert,
    );
    if (items.length === 0) {
      throw new BadRequestException('이 자격증의 공개 문항이 없습니다.');
    }
    const picked = shuffle(items).slice(0, preset.count);
    const startedAt = new Date();
    const deadlineAt = new Date(
      startedAt.getTime() + preset.minutes * 60 * 1000,
    );
    const session = await this.sessions.save(
      this.sessions.create({
        id: randomUUID(),
        userId,
        certificationType: cert,
        questionIds: picked.map((item) => item._id.toString()),
        requestedCount: preset.count,
        durationMinutes: preset.minutes,
        startedAt,
        deadlineAt,
        submittedAt: null,
        timedOut: false,
        status: 'in_progress',
        correctCount: null,
        totalCount: picked.length,
        scaledScore: null,
        domainScores: null,
        results: null,
        statsExcluded: false,
      }),
    );
    return this.toInProgress(session, picked);
  }

  async list(userId: number) {
    const rows = await this.sessions.find({
      where: { userId },
      order: { startedAt: 'DESC' },
    });
    return rows.map((row) => this.toSummary(row));
  }

  async detail(userId: number, examId: string) {
    const session = await this.requireOwn(userId, examId);
    if (session.status === 'submitted') {
      return {
        ...this.toSummary(session),
        scoringNote: SCALED_SCORE_NOTE,
        scaledScoreMax: SCALED_SCORE_MAX,
        domainScores: session.domainScores ?? [],
        results: session.results ?? [],
      };
    }
    return this.toInProgress(session);
  }

  async submit(
    userId: number,
    role: 'user' | 'admin',
    examId: string,
    answers: QuizAnswerDto[],
  ) {
    const session = await this.requireOwn(userId, examId);
    if (session.status === 'submitted') {
      throw new ConflictException('이미 제출한 모의고사입니다.');
    }
    const allowed = new Set(session.questionIds);
    for (const answer of answers) {
      if (!allowed.has(answer.questionId.trim().toLowerCase())) {
        throw new BadRequestException('이 모의고사에 없는 문항입니다.');
      }
    }
    const byId = new Map(
      answers.map((answer) => [
        answer.questionId.trim().toLowerCase(),
        answer.selected ?? null,
      ]),
    );
    const complete: QuizAnswerDto[] = session.questionIds.map((questionId) => ({
      questionId,
      selected: byId.get(questionId) ?? null,
    }));
    const outcome = await gradePublishedAnswers(
      this.questionItemModel,
      this.questionModel,
      complete,
    );
    const now = new Date();
    const timedOut = now.getTime() > session.deadlineAt.getTime();
    const domains = domainScores(outcome.graded);
    const score = scaledScore(outcome.correctCount, outcome.total);
    const statsExcluded = role === 'admin';

    session.submittedAt = now;
    session.timedOut = timedOut;
    session.status = 'submitted';
    session.correctCount = outcome.correctCount;
    session.totalCount = outcome.total;
    session.scaledScore = score;
    session.domainScores = domains;
    session.statsExcluded = statsExcluded;
    session.results = outcome.graded.map((item) => ({
      questionId: item.questionId,
      selected: item.selected,
      correctAnswer: item.correctAnswer,
      isCorrect: item.isCorrect,
      explanation: item.explanation,
      questionCategory: item.questionCategory,
    }));
    await this.sessions.save(session);

    if (!statsExcluded) {
      const rows = outcome.graded.map((item) =>
        this.questionAttempts.create({
          userId,
          workbookId: item.workbookId,
          certificationType: item.certificationType,
          questionId: item.questionId,
          questionCategory: item.questionCategory,
          difficulty: item.difficulty,
          selectedAnswer: serializeStoredAnswer(item.selected),
          correctAnswer: serializeStoredAnswer(item.correctAnswer) ?? '',
          isCorrect: item.isCorrect,
          submissionId: session.id,
          mode: 'exam',
        }),
      );
      if (rows.length > 0) await this.questionAttempts.save(rows);
      await this.reviews.applyResults(
        userId,
        outcome.graded.map((item) => ({
          questionId: item.questionId,
          isCorrect: item.isCorrect,
        })),
        now,
      );
    }

    return {
      id: session.id,
      total: outcome.total,
      correctCount: outcome.correctCount,
      accuracy:
        outcome.total > 0
          ? Number(((outcome.correctCount / outcome.total) * 100).toFixed(1))
          : 0,
      scaledScore: score,
      scaledScoreMax: SCALED_SCORE_MAX,
      scoringNote: SCALED_SCORE_NOTE,
      timedOut,
      domainScores: domains,
      results: outcome.results,
      statsExcluded,
    };
  }

  private async requireOwn(userId: number, examId: string) {
    const session = await this.sessions.findOne({
      where: { id: examId, userId },
    });
    if (!session) throw new NotFoundException('모의고사를 찾을 수 없습니다.');
    return session;
  }

  private toSummary(session: ExamSession) {
    return {
      id: session.id,
      certificationType: session.certificationType,
      status: session.status,
      requestedCount: session.requestedCount,
      questionCount: session.questionIds.length,
      durationMinutes: session.durationMinutes,
      startedAt: session.startedAt.toISOString(),
      deadlineAt: session.deadlineAt.toISOString(),
      submittedAt: session.submittedAt?.toISOString() ?? null,
      timedOut: session.timedOut,
      correctCount: session.correctCount,
      totalCount: session.totalCount,
      scaledScore: session.scaledScore,
    };
  }

  private async toInProgress(
    session: ExamSession,
    known?: QuestionItemDocument[],
  ) {
    const items =
      known ??
      (await this.questionItemModel
        .find({
          _id: {
            $in: session.questionIds
              .filter((id) => /^[a-f0-9]{24}$/.test(id))
              .map((id) => new Types.ObjectId(id)),
          },
        })
        .exec());
    const itemMap = new Map(items.map((item) => [item._id.toString(), item]));
    return {
      ...this.toSummary(session),
      questions: session.questionIds.flatMap((id, index) => {
        const item = itemMap.get(id);
        if (!item) return [];
        return [
          {
            id: item._id.toString(),
            questionId: item.questionId.toString(),
            questionNumber: index + 1,
            questionDescription: item.questionDescription,
            choices: item.choices,
            hint: item.hint ?? '',
            difficulty: item.difficulty,
            questionCategory: item.questionCategory,
            answerCount: answerCount(item.answer),
          },
        ];
      }),
    };
  }
}
