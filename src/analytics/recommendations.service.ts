import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { InjectRepository } from '@nestjs/typeorm';
import { Model, Types } from 'mongoose';
import { In, Repository } from 'typeorm';
import {
  QuestionItem,
  QuestionItemDocument,
} from '../admin/schemas/question-item.schema';
import { Question, QuestionDocument } from '../admin/schemas/question.schema';
import { loadCompletePublishedItems } from '../content/published-workbooks';
import { commentModel, createEmbedding, getOpenAIClient } from '../embedding';
import { kstDateString } from '../kst';
import { answerCount } from '../quiz/answers';
import { embeddingPending } from '../quiz/embedding-pending';
import { contentHash, cosineSimilarity } from '../vector';
import { weaknessCacheDecision } from './weakness-cache';
import { User } from '../users/user.entity';
import { QuestionAttempt } from './entities/question-attempt.entity';
import { QuestionEmbedding } from './entities/question-embedding.entity';
import { UserWeaknessComment } from './entities/user-weakness-comment.entity';

export const WEAKNESS_ANALYSIS_REQUIRED_ATTEMPTS = 50;

type RecommendedQuestion = {
  id: string;
  questionId: string;
  questionNumber: number;
  certificationType?: string | null;
  questionDescription: string;
  choices: string[];
  hint: string;
  difficulty: string;
  questionCategory: string;
  answerCount: number;
  similarity: number;
  recommendReason: string;
};

@Injectable()
export class RecommendationsService {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    @InjectRepository(QuestionAttempt)
    private readonly questionAttemptRepository: Repository<QuestionAttempt>,
    @InjectRepository(QuestionEmbedding)
    private readonly questionEmbeddingRepository: Repository<QuestionEmbedding>,
    @InjectRepository(UserWeaknessComment)
    private readonly userWeaknessCommentRepository: Repository<UserWeaknessComment>,
    @InjectModel(Question.name)
    private readonly questionModel: Model<QuestionDocument>,
    @InjectModel(QuestionItem.name)
    private readonly questionItemModel: Model<QuestionItemDocument>,
  ) {}

  private normalizeQuestionText(item: QuestionItemDocument) {
    const choices = Array.isArray(item.choices) ? item.choices : [];
    return [
      `문제: ${item.questionDescription}`,
      `선택지: ${choices.map((choice, index) => `${index + 1}. ${choice}`).join(' / ')}`,
      `유형: ${item.questionCategory}`,
      `난이도: ${item.difficulty}`,
      `힌트: ${item.hint?.trim() || '없음'}`,
    ].join('\n');
  }

  private toRecommendedQuestion(
    item: QuestionItemDocument,
    similarity: number,
    recommendReason: string,
    questionNumber: number,
    certificationType: string | null = null,
  ): RecommendedQuestion {
    return {
      id: item._id.toString(),
      questionId: item.questionId.toString(),
      questionNumber,
      certificationType,
      questionDescription: item.questionDescription,
      choices: item.choices,
      hint: item.hint ?? '',
      difficulty: item.difficulty,
      questionCategory: item.questionCategory,
      answerCount: answerCount(item.answer),
      similarity: Number(similarity.toFixed(4)),
      recommendReason,
    };
  }

  /** 쓰기 경로 전용. 읽기 API에서는 호출하지 않는다. */
  private async ensureQuestionEmbeddings(items: QuestionItemDocument[]) {
    if (items.length === 0) return [];

    const itemIds = items.map((item) => item._id.toString());
    const workbookIds = [
      ...new Set(items.map((item) => item.questionId.toString())),
    ];
    const workbookRows = await this.questionModel
      .find({ _id: { $in: workbookIds } })
      .select({ _id: 1, certificationType: 1 })
      .lean()
      .exec();
    const certificationMap = new Map(
      workbookRows.map((row) => [String(row._id), row.certificationType]),
    );
    const existingRows = await this.questionEmbeddingRepository.find({
      where: { questionId: In(itemIds) },
    });
    const existingMap = new Map(
      existingRows.map((row) => [row.questionId, row]),
    );
    const savedRows: QuestionEmbedding[] = [];

    for (const item of items) {
      const questionId = item._id.toString();
      const content = this.normalizeQuestionText(item);
      const hash = contentHash(content);
      const existing = existingMap.get(questionId);

      if (existing && existing.contentHash === hash) {
        savedRows.push(existing);
        continue;
      }

      const embedding = await createEmbedding(content);
      const row = existing ?? this.questionEmbeddingRepository.create();
      row.questionId = questionId;
      row.workbookId = item.questionId.toString();
      row.certificationType =
        certificationMap.get(item.questionId.toString()) ?? null;
      row.questionCategory = item.questionCategory;
      row.difficulty = item.difficulty;
      row.contentHash = hash;
      row.embedding = embedding;
      savedRows.push(await this.questionEmbeddingRepository.save(row));
    }

    return savedRows;
  }

  /** 저장·게시는 이미 끝난 뒤 호출한다. 실패하면 true. */
  async syncQuestionEmbeddingsForWorkbook(workbookMongoId: string) {
    const items = await this.questionItemModel
      .find({ questionId: new Types.ObjectId(workbookMongoId) })
      .sort({ questionNumber: 1 })
      .exec();
    return embeddingPending(() => this.ensureQuestionEmbeddings(items));
  }

  async syncQuestionEmbeddingForItem(item: QuestionItemDocument) {
    return embeddingPending(() => this.ensureQuestionEmbeddings([item]));
  }

  /** 공개 문항 중 임베딩이 없거나 본문이 바뀐 문항을 다시 색인한다. */
  async reindexPublishedEmbeddings() {
    const workbooks = await this.questionModel
      .find({ status: { $ne: 'draft' } })
      .select({ _id: 1 })
      .exec();
    let attempted = 0;
    let failed = 0;
    for (const workbook of workbooks) {
      const items = await this.questionItemModel
        .find({ questionId: workbook._id })
        .exec();
      for (const item of items) {
        attempted += 1;
        const pending = await this.syncQuestionEmbeddingForItem(item);
        if (pending) failed += 1;
      }
    }
    return {
      attempted,
      indexed: attempted - failed,
      embeddingPending: failed > 0,
    };
  }

  private async recentAttempts(userId: number) {
    return this.questionAttemptRepository.find({
      where: { userId },
      order: { createdAt: 'DESC' },
      take: 50,
    });
  }

  private async requireUser(userId: number) {
    const user = await this.usersRepository.findOne({ where: { id: userId } });
    if (!user) {
      throw new UnauthorizedException('사용자 정보를 찾을 수 없습니다.');
    }
    return user;
  }

  async getRecommendedQuestions(userId: number, limit = 20) {
    const safeLimit = Math.min(Math.max(limit, 1), 50);
    const user = await this.requireUser(userId);
    const targetCertificationType = user.targetCertificationType;

    const attempts = await this.recentAttempts(userId);
    if (attempts.length < WEAKNESS_ANALYSIS_REQUIRED_ATTEMPTS) {
      throw new BadRequestException(
        `약점 기반 유사 문제는 최근 ${WEAKNESS_ANALYSIS_REQUIRED_ATTEMPTS}문제 풀이 기록이 쌓인 뒤 제공됩니다.`,
      );
    }
    if (!attempts.some((attempt) => !attempt.isCorrect)) return [];

    const { items: publishedItems } = await loadCompletePublishedItems(
      this.questionModel,
      this.questionItemModel,
      targetCertificationType,
    );
    const publishedIds = publishedItems.map((item) => item._id.toString());
    const attemptIds = attempts.map((attempt) => attempt.questionId);
    const lookupIds = [...new Set([...publishedIds, ...attemptIds])];
    const embeddingRows = lookupIds.length
      ? await this.questionEmbeddingRepository.find({
          where: { questionId: In(lookupIds) },
        })
      : [];
    const embeddingMap = new Map(
      embeddingRows.map((row) => [row.questionId, row]),
    );

    const firstEmbedding = attempts
      .map((attempt) => embeddingMap.get(attempt.questionId)?.embedding)
      .find((embedding): embedding is number[] => Array.isArray(embedding));
    if (!firstEmbedding) return [];

    const now = Date.now();
    const weaknessVector = new Array(firstEmbedding.length).fill(0) as number[];
    let signalCount = 0;

    for (const attempt of attempts) {
      const embedding = embeddingMap.get(attempt.questionId)?.embedding;
      if (!embedding) continue;

      const elapsedDays = Math.max(
        0,
        (now - attempt.createdAt.getTime()) / (24 * 60 * 60 * 1000),
      );
      const timeWeight = Math.exp(-elapsedDays / 14);
      const resultWeight = attempt.isCorrect ? -0.35 : 1;
      const weight = timeWeight * resultWeight;

      for (let i = 0; i < weaknessVector.length; i += 1) {
        weaknessVector[i] += (embedding[i] ?? 0) * weight;
      }
      signalCount += 1;
    }

    const vectorMagnitude = Math.sqrt(
      weaknessVector.reduce((sum, value) => sum + value * value, 0),
    );
    if (signalCount === 0 || vectorMagnitude === 0) return [];

    const attemptCounts = new Map<string, number>();
    const recentlyCorrectIds = new Set<string>();
    const weaknessSummary = new Map<
      string,
      { wrong: number; correct: number }
    >();

    for (const attempt of attempts) {
      attemptCounts.set(
        attempt.questionId,
        (attemptCounts.get(attempt.questionId) ?? 0) + 1,
      );
      if (attempt.isCorrect) recentlyCorrectIds.add(attempt.questionId);

      const summary = weaknessSummary.get(attempt.questionCategory) ?? {
        wrong: 0,
        correct: 0,
      };
      if (attempt.isCorrect) summary.correct += 1;
      else summary.wrong += 1;
      weaknessSummary.set(attempt.questionCategory, summary);
    }

    const itemMap = new Map(
      publishedItems.map((item) => [item._id.toString(), item]),
    );
    const scored: Array<{
      item: QuestionItemDocument;
      score: number;
      baseSimilarity: number;
      certificationType: string | null;
    }> = [];

    for (const questionId of publishedIds) {
      const row = embeddingMap.get(questionId);
      const item = itemMap.get(questionId);
      if (!row || !item) continue;
      const baseSimilarity = cosineSimilarity(weaknessVector, row.embedding);
      const attemptedPenalty = Math.min(
        0.3,
        (attemptCounts.get(questionId) ?? 0) * 0.05,
      );
      const correctPenalty = recentlyCorrectIds.has(questionId) ? 0.25 : 0;
      scored.push({
        item,
        score: baseSimilarity - attemptedPenalty - correctPenalty,
        baseSimilarity,
        certificationType: row.certificationType,
      });
    }

    const recentWrongRows = await this.questionAttemptRepository
      .createQueryBuilder('qa')
      .select('qa.questionId', 'questionId')
      .where('qa.userId = :userId', { userId })
      .andWhere('qa.isCorrect = false')
      .andWhere('qa.createdAt > NOW(6) - INTERVAL 24 HOUR')
      .getRawMany<{ questionId: string }>();
    const recentWrongIds = new Set(
      recentWrongRows.map((row) => row.questionId),
    );

    return scored
      .filter((row) => !recentWrongIds.has(row.item._id.toString()))
      .sort((a, b) => b.score - a.score)
      .slice(0, safeLimit)
      .map((row, index) => {
        const categorySummary = weaknessSummary.get(row.item.questionCategory);
        const recommendReason =
          categorySummary && categorySummary.wrong > 0
            ? `최근 ${row.item.questionCategory} 유형 오답 패턴과 문제 스타일 유사도가 높습니다.`
            : row.baseSimilarity >= 0.7
              ? '최근 오답 문제와 표현 방식과 풀이 흐름이 유사합니다.'
              : '최근 풀이 기록에서 남아있는 약점 벡터와 유사합니다.';

        return this.toRecommendedQuestion(
          row.item,
          row.baseSimilarity,
          recommendReason,
          index + 1,
          row.certificationType,
        );
      });
  }

  async getDailyQuestions(userId: number, limit = 5) {
    const safeLimit = Math.min(Math.max(limit, 1), 20);
    const user = await this.requireUser(userId);
    if (!user.targetCertificationType) {
      throw new BadRequestException(
        '오늘의 문제를 받으려면 목표 자격증을 먼저 선택해주세요.',
      );
    }
    const targetCertificationType = user.targetCertificationType;

    const { items: publishedItems } = await loadCompletePublishedItems(
      this.questionModel,
      this.questionItemModel,
      targetCertificationType,
    );
    if (publishedItems.length === 0) return [];

    const today = kstDateString();
    const seededItems = publishedItems
      .map((item) => {
        const seed = `${today}:${userId}:${targetCertificationType}:${item._id.toString()}`;
        const score = parseInt(contentHash(seed).slice(0, 12), 16);
        return { item, score };
      })
      .sort((a, b) => a.score - b.score)
      .slice(0, safeLimit);

    return seededItems.map((row, index) =>
      this.toRecommendedQuestion(
        row.item,
        0,
        `${targetCertificationType} 오늘의 랜덤 문제입니다.`,
        index + 1,
        targetCertificationType,
      ),
    );
  }

  async getWeaknessComment(userId: number) {
    const attempts = await this.recentAttempts(userId);
    const attemptCount = attempts.length;
    const remainingAttemptCount = Math.max(
      WEAKNESS_ANALYSIS_REQUIRED_ATTEMPTS - attemptCount,
      0,
    );

    if (attemptCount === 0) {
      return {
        comment:
          '아직 풀이 기록이 부족합니다. 몇 문제를 풀고 나면 약점 분석을 제공할 수 있습니다.',
        attemptCount: 0,
        requiredAttemptCount: WEAKNESS_ANALYSIS_REQUIRED_ATTEMPTS,
        remainingAttemptCount: WEAKNESS_ANALYSIS_REQUIRED_ATTEMPTS,
        ready: false,
      };
    }

    if (attemptCount < WEAKNESS_ANALYSIS_REQUIRED_ATTEMPTS) {
      return {
        comment: '',
        attemptCount,
        requiredAttemptCount: WEAKNESS_ANALYSIS_REQUIRED_ATTEMPTS,
        remainingAttemptCount,
        ready: false,
      };
    }

    // 추천과 OpenAI보다 먼저 당일 캐시를 본다.
    const commentDate = kstDateString();
    const cached = await this.userWeaknessCommentRepository.findOne({
      where: { userId, commentDate },
    });
    const weaknessBody = (comment: string, extra: Record<string, unknown>) => ({
      comment,
      attemptCount,
      requiredAttemptCount: WEAKNESS_ANALYSIS_REQUIRED_ATTEMPTS,
      remainingAttemptCount,
      ready: true,
      ...extra,
    });

    const summaryMap = new Map<
      string,
      { wrong: number; correct: number; latestAt: string | null }
    >();
    for (const attempt of attempts) {
      const summary = summaryMap.get(attempt.questionCategory) ?? {
        wrong: 0,
        correct: 0,
        latestAt: null,
      };
      if (attempt.isCorrect) summary.correct += 1;
      else summary.wrong += 1;
      if (
        !summary.latestAt ||
        attempt.createdAt.toISOString() > summary.latestAt
      ) {
        summary.latestAt = attempt.createdAt.toISOString();
      }
      summaryMap.set(attempt.questionCategory, summary);
    }
    const weaknessSummary = [...summaryMap.entries()]
      .map(([category, summary]) => ({ category, ...summary }))
      .sort((a, b) => b.wrong - a.wrong || b.correct - a.correct)
      .slice(0, 6);

    const recommendations = await this.getRecommendedQuestions(userId, 5);
    const recommendationSummary = recommendations.map((item) => ({
      category: item.questionCategory,
      difficulty: item.difficulty,
      reason: item.recommendReason,
    }));
    const commentInput = JSON.stringify({
      weaknessSummary,
      recommendations: recommendationSummary,
    });
    const inputHash = contentHash(commentInput);
    const decision = weaknessCacheDecision({
      cachedHash: cached?.inputHash ?? null,
      nextHash: inputHash,
      regenerationCount: cached?.regenerationCount ?? 0,
    });
    if (decision === 'use' || decision === 'limit') {
      return weaknessBody(cached!.comment, {
        cached: true,
        regenerationLimited: decision === 'limit',
      });
    }

    const prompt = [
      'AWS 자격증 퀴즈 학습자의 최근 풀이 기록을 보고 2문장 이내 한국어 코멘트를 작성하세요.',
      '단정적인 표현보다 학습 조언처럼 말하세요.',
      '최근 정답으로 개선되는 영역이 있으면 함께 언급하세요.',
      `최근 유형 요약: ${JSON.stringify(weaknessSummary)}`,
      `추천 문제 공통 특징: ${JSON.stringify(recommendationSummary)}`,
    ].join('\n');

    const response = await getOpenAIClient().chat.completions.create({
      model: commentModel(),
      messages: [
        {
          role: 'system',
          content:
            '너는 AWS 자격증 퀴즈 학습을 돕는 한국어 튜터다. 사용자의 약점과 개선 흐름을 짧고 구체적으로 말한다.',
        },
        { role: 'user', content: prompt },
      ],
      temperature: 0.4,
      max_tokens: 180,
    });
    const comment =
      response.choices[0]?.message?.content?.trim() ??
      '최근 풀이 기록을 기준으로 약점 분석을 생성하지 못했습니다.';

    const cacheRow =
      cached ??
      this.userWeaknessCommentRepository.create({
        userId,
        commentDate,
      });
    cacheRow.inputHash = inputHash;
    cacheRow.comment = comment;
    cacheRow.regenerationCount =
      decision === 'regenerate' ? (cached?.regenerationCount ?? 0) + 1 : 0;
    try {
      await this.userWeaknessCommentRepository.save(cacheRow);
    } catch (error) {
      const raced = await this.userWeaknessCommentRepository.findOne({
        where: { userId, commentDate },
      });
      if (!raced) throw error;
      return weaknessBody(raced.comment, {
        cached: true,
        regenerationLimited: false,
      });
    }

    return weaknessBody(comment, {
      cached: false,
      regenerationLimited: false,
    });
  }
}
