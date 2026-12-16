import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { kstDateString } from '../kst';
import { serializeStoredAnswer } from '../quiz/answers';
import { QuestionReport } from './question-report.entity';

export const REPORT_REASONS = [
  'wrong_answer',
  'wrong_choices',
  'wrong_explanation',
  'typo',
  'other',
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

@Injectable()
export class QuestionReportService {
  constructor(
    @InjectRepository(QuestionReport)
    private readonly reports: Repository<QuestionReport>,
  ) {}

  async create(
    userId: number,
    input: {
      questionId: string;
      reason: string;
      body: string;
      selected?: string | string[] | null;
    },
  ) {
    const questionId = input.questionId.trim().toLowerCase();
    if (!/^[a-f0-9]{24}$/.test(questionId)) {
      throw new BadRequestException('문항 id가 올바르지 않습니다.');
    }
    if (!REPORT_REASONS.includes(input.reason as ReportReason)) {
      throw new BadRequestException('신고 사유가 올바르지 않습니다.');
    }
    const body = input.body.trim();
    if (!body) throw new BadRequestException('신고 내용을 입력해 주세요.');
    if (body.length > 300) {
      throw new BadRequestException('신고 내용은 300자 이하로 적어 주세요.');
    }
    const reportDate = kstDateString();
    const duplicate = await this.reports.findOne({
      where: { userId, questionId, reportDate },
    });
    if (duplicate) {
      throw new ConflictException('오늘 이미 이 문항을 신고했습니다.');
    }
    const saved = await this.reports.save(
      this.reports.create({
        userId,
        questionId,
        reportDate,
        reason: input.reason,
        body,
        selectedAnswer: serializeStoredAnswer(input.selected),
        status: 'open',
        kind: 'user_report',
        adminMemo: null,
      }),
    );
    return this.toResponse(saved);
  }

  async list(status?: string) {
    const where: { status?: 'open' | 'fixed' | 'dismissed' } =
      status === 'open' || status === 'fixed' || status === 'dismissed'
        ? { status }
        : {};
    const rows = await this.reports.find({
      where,
      order: { id: 'DESC' },
      take: 200,
    });
    return rows.map((row) => this.toResponse(row));
  }

  async update(
    id: number,
    input: { status?: string; adminMemo?: string | null },
  ) {
    const row = await this.reports.findOne({ where: { id } });
    if (!row) throw new NotFoundException('신고를 찾을 수 없습니다.');
    if (
      input.status !== undefined &&
      input.status !== 'open' &&
      input.status !== 'fixed' &&
      input.status !== 'dismissed'
    ) {
      throw new BadRequestException('신고 상태가 올바르지 않습니다.');
    }
    if (input.status) row.status = input.status;
    if (input.adminMemo !== undefined) {
      row.adminMemo = input.adminMemo?.trim() || null;
    }
    return this.toResponse(await this.reports.save(row));
  }

  private toResponse(row: QuestionReport) {
    return {
      id: row.id,
      userId: row.userId,
      questionId: row.questionId,
      reportDate: row.reportDate,
      reason: row.reason,
      body: row.body,
      selectedAnswer: row.selectedAnswer,
      status: row.status,
      kind: row.kind,
      adminMemo: row.adminMemo,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
