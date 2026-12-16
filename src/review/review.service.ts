import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { InjectRepository } from '@nestjs/typeorm';
import { Model, Types } from 'mongoose';
import { In, LessThanOrEqual, Repository } from 'typeorm';
import {
  QuestionItem,
  QuestionItemDocument,
} from '../admin/schemas/question-item.schema';
import { Question, QuestionDocument } from '../admin/schemas/question.schema';
import { kstEndOfDay, kstStartOfDay } from '../kst';
import { answerCount } from '../quiz/answers';
import { nextReviewState } from './schedule';
import { ReviewSchedule } from './review-schedule.entity';

@Injectable()
export class ReviewService {
  constructor(
    @InjectRepository(ReviewSchedule)
    private readonly schedules: Repository<ReviewSchedule>,
    @InjectModel(QuestionItem.name)
    private readonly questionItemModel: Model<QuestionItemDocument>,
    @InjectModel(Question.name)
    private readonly questionModel: Model<QuestionDocument>,
  ) {}

  async applyResults(
    userId: number,
    rows: Array<{ questionId: string; isCorrect: boolean }>,
    now = new Date(),
  ) {
    const latest = new Map<string, boolean>();
    for (const row of rows) latest.set(row.questionId, row.isCorrect);
    if (latest.size === 0) return;

    const existing = await this.schedules.find({
      where: { userId, questionId: In([...latest.keys()]) },
    });
    const byQuestion = new Map(existing.map((row) => [row.questionId, row]));
    const saving: ReviewSchedule[] = [];

    for (const [questionId, isCorrect] of latest) {
      const current = byQuestion.get(questionId) ?? null;
      const next = nextReviewState(
        current
          ? {
              intervalDays: current.intervalDays,
              graduated: current.graduated,
              nextReviewAt: current.nextReviewAt,
            }
          : null,
        isCorrect,
        now,
      );
      if (!next) continue;
      const row = current ?? this.schedules.create({ userId, questionId });
      row.intervalDays = next.intervalDays;
      row.graduated = next.graduated;
      row.nextReviewAt = next.nextReviewAt;
      saving.push(row);
    }

    if (saving.length > 0) await this.schedules.save(saving);
  }

  async summary(userId: number, now = new Date()) {
    const start = kstStartOfDay(now);
    const end = kstEndOfDay(now);
    const dueToday = await this.schedules.count({
      where: {
        userId,
        graduated: false,
        nextReviewAt: LessThanOrEqual(end),
      },
    });
    const overdue = await this.schedules.count({
      where: {
        userId,
        graduated: false,
        nextReviewAt: LessThanOrEqual(new Date(start.getTime() - 1)),
      },
    });
    const graduated = await this.schedules.count({
      where: { userId, graduated: true },
    });
    return { dueToday, overdue, graduated };
  }

  async dueQuestions(userId: number, limit: number, now = new Date()) {
    const rows = await this.schedules.find({
      where: {
        userId,
        graduated: false,
        nextReviewAt: LessThanOrEqual(kstEndOfDay(now)),
      },
      order: { nextReviewAt: 'ASC' },
      take: limit,
    });
    const ids = rows
      .map((row) => row.questionId)
      .filter((id) => /^[a-f0-9]{24}$/.test(id))
      .map((id) => new Types.ObjectId(id));
    const items = ids.length
      ? await this.questionItemModel.find({ _id: { $in: ids } }).exec()
      : [];
    const itemMap = new Map(items.map((item) => [item._id.toString(), item]));
    const workbookIds = [
      ...new Set(items.map((item) => item.questionId.toString())),
    ]
      .filter((id) => /^[a-f0-9]{24}$/.test(id))
      .map((id) => new Types.ObjectId(id));
    const workbooks = workbookIds.length
      ? await this.questionModel
          .find({ _id: { $in: workbookIds } })
          .select({ status: 1 })
          .exec()
      : [];
    const published = new Set(
      workbooks
        .filter((workbook) => workbook.status !== 'draft')
        .map((workbook) => workbook._id.toString()),
    );

    return rows.flatMap((row) => {
      const item = itemMap.get(row.questionId);
      if (!item || !published.has(item.questionId.toString())) return [];
      return [
        {
          id: item._id.toString(),
          questionId: item.questionId.toString(),
          questionNumber: item.questionNumber,
          questionDescription: item.questionDescription,
          choices: item.choices,
          hint: item.hint ?? '',
          difficulty: item.difficulty,
          questionCategory: item.questionCategory,
          answerCount: answerCount(item.answer),
          intervalDays: row.intervalDays,
          nextReviewAt: row.nextReviewAt?.toISOString() ?? null,
        },
      ];
    });
  }
}
