import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { InjectRepository } from '@nestjs/typeorm';
import { Model } from 'mongoose';
import { In, Repository } from 'typeorm';
import { RecommendationsService } from '../analytics/recommendations.service';
import { QuestionEmbedding } from '../analytics/entities/question-embedding.entity';
import { findCompletePublishedWorkbooks } from '../content/published-workbooks';
import { createEmbedding } from '../embedding';
import { parseObjectId } from '../object-id';
import { parseLimit } from '../parse-limit';
import {
  ItemStatsService,
  filterItemStats,
} from '../analytics/item-stats.service';
import { answerCount, answerList, storedAnswerValue } from '../quiz/answers';
import { toPublicCategoryNames } from './public-catalog';
import { cosineSimilarity } from '../vector';
import { CreateNoticeDto } from './dto/create-notice.dto';
import { CreateQuestionItemDto } from './dto/create-question-item.dto';
import { CreateQuestionDto } from './dto/create-question.dto';
import { RecommendQuestionCategoryDto } from './dto/recommend-question-category.dto';
import { UpdateNoticeDto } from './dto/update-notice.dto';
import { UpdateQuestionItemDto } from './dto/update-question-item.dto';
import { UpdateQuestionDto } from './dto/update-question.dto';
import { Notice, NoticeDocument } from './schemas/notice.schema';
import {
  QuestionItem,
  QuestionItemDocument,
} from './schemas/question-item.schema';
import { Question, QuestionDocument } from './schemas/question.schema';

const WORKBOOK_NOT_FOUND = '문제집을 찾을 수 없습니다.';
const NOTICE_NOT_FOUND = '공지글을 찾을 수 없습니다.';
const ITEM_NOT_FOUND = '문제를 찾을 수 없습니다.';

@Injectable()
export class AdminService {
  constructor(
    private readonly recommendationsService: RecommendationsService,
    @InjectRepository(QuestionEmbedding)
    private readonly questionEmbeddingRepository: Repository<QuestionEmbedding>,
    @InjectModel(Notice.name)
    private readonly noticeModel: Model<NoticeDocument>,
    @InjectModel(Question.name)
    private readonly questionModel: Model<QuestionDocument>,
    @InjectModel(QuestionItem.name)
    private readonly questionItemModel: Model<QuestionItemDocument>,
    private readonly itemStats: ItemStatsService,
  ) {}

  private toIsoDate(value: unknown) {
    return value instanceof Date ? value.toISOString() : null;
  }

  private toNoticeResponse(notice: NoticeDocument) {
    const createdAt = this.toIsoDate(notice.get('createdAt') as unknown);
    return {
      id: notice._id.toString(),
      title: notice.title,
      body: notice.body,
      pinned: notice.pinned,
      createdAt,
    };
  }

  private toQuestionResponse(question: QuestionDocument) {
    const createdAt = this.toIsoDate(question.get('createdAt') as unknown);
    const updatedAt = this.toIsoDate(question.get('updatedAt') as unknown);
    return {
      id: question._id.toString(),
      certificationType: question.certificationType,
      title: question.title,
      summary: question.summary,
      questionCount: question.questionCount,
      status: question.status === 'draft' ? 'draft' : 'published',
      createdAt,
      updatedAt,
    };
  }

  private toPublicQuestionResponse(question: QuestionDocument) {
    const full = this.toQuestionResponse(question);
    return {
      id: full.id,
      certificationType: full.certificationType,
      title: full.title,
      summary: full.summary,
      questionCount: full.questionCount,
      createdAt: full.createdAt,
      updatedAt: full.updatedAt,
    };
  }

  /** 관리자 편집용. 정답과 해설을 포함한다. */
  private toQuestionItemResponse(item: QuestionItemDocument) {
    return {
      id: item._id.toString(),
      questionId: item.questionId.toString(),
      questionNumber: item.questionNumber,
      questionDescription: item.questionDescription,
      choices: item.choices,
      answer: answerList(item.answer),
      hint: item.hint ?? '',
      explanation: item.explanation ?? '',
      difficulty: item.difficulty,
      questionCategory: item.questionCategory,
    };
  }

  /** 공개·학습 화면용. 정답과 해설은 채점 API에서만 내려 준다. */
  private toPublicQuestionItemResponse(item: QuestionItemDocument) {
    return {
      id: item._id.toString(),
      questionId: item.questionId.toString(),
      questionNumber: item.questionNumber,
      questionDescription: item.questionDescription,
      choices: item.choices,
      hint: item.hint ?? '',
      difficulty: item.difficulty,
      questionCategory: item.questionCategory,
      answerCount: answerCount(item.answer),
    };
  }

  private buildDraftQuestionText(dto: RecommendQuestionCategoryDto) {
    const choices = dto.choices?.filter(Boolean).join(' / ') || '없음';
    return [
      `문제: ${dto.questionDescription.trim()}`,
      `선택지: ${choices}`,
      `정답: ${dto.answer?.trim() || '없음'}`,
      `힌트: ${dto.hint?.trim() || '없음'}`,
      `난이도: ${dto.difficulty?.trim() || '없음'}`,
    ].join('\n');
  }

  async recommendQuestionCategory(dto: RecommendQuestionCategoryDto) {
    const questionDescription = dto.questionDescription.trim();
    if (!questionDescription) {
      throw new BadRequestException('문제 설명을 입력해주세요.');
    }

    const allowedCategories = dto.categories
      .map((category) => category.value.trim())
      .filter((category) => category.length > 0);
    if (allowedCategories.length === 0) {
      throw new BadRequestException(
        '추천할 기존 카테고리가 없습니다. 먼저 카테고리를 직접 작성해 저장해주세요.',
      );
    }

    const draftQuestionText = this.buildDraftQuestionText({
      ...dto,
      questionDescription,
    });
    const draftEmbedding = await createEmbedding(draftQuestionText);
    const existingEmbeddings = await this.questionEmbeddingRepository.find({
      where: { questionCategory: In(allowedCategories) },
    });
    const similarRows = existingEmbeddings
      .map((row) => ({
        category: row.questionCategory,
        similarity: cosineSimilarity(draftEmbedding, row.embedding),
      }))
      .filter((row) => row.similarity > 0)
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, 30);

    if (similarRows.length === 0) {
      throw new ServiceUnavailableException(
        '비교할 기존 문제 임베딩이 없습니다. 먼저 기존 문제 임베딩을 생성해주세요.',
      );
    }

    const categoryScores = new Map<
      string,
      { count: number; maxSimilarity: number; sumSimilarity: number }
    >();
    for (const row of similarRows) {
      const current = categoryScores.get(row.category) ?? {
        count: 0,
        maxSimilarity: 0,
        sumSimilarity: 0,
      };
      current.count += 1;
      current.maxSimilarity = Math.max(current.maxSimilarity, row.similarity);
      current.sumSimilarity += row.similarity;
      categoryScores.set(row.category, current);
    }

    return [...categoryScores.entries()]
      .map(([category, score]) => {
        const averageSimilarity = score.sumSimilarity / score.count;
        const countBoost = Math.min(score.count / 10, 1);
        const finalScore =
          score.maxSimilarity * 0.6 +
          averageSimilarity * 0.3 +
          countBoost * 0.1;
        return {
          category,
          score: Number(finalScore.toFixed(4)),
          maxSimilarity: Number(score.maxSimilarity.toFixed(4)),
          averageSimilarity: Number(averageSimilarity.toFixed(4)),
          similarQuestionCount: score.count,
          reason: `기존 ${category} 문제 ${score.count}개와 유사합니다. 최고 유사도 ${score.maxSimilarity.toFixed(2)}, 평균 유사도 ${averageSimilarity.toFixed(2)} 기준입니다.`,
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
  }

  async getUsedQuestionCategories() {
    const categories = await this.questionItemModel
      .distinct<string>('questionCategory', {
        questionCategory: { $exists: true, $ne: '' },
      })
      .exec();

    return [
      ...new Set(
        categories
          .filter(
            (category): category is string => typeof category === 'string',
          )
          .map((category) => category.trim()),
      ),
    ]
      .filter((category) => category.length > 0)
      .sort((a, b) => a.localeCompare(b, 'ko'));
  }

  async createNotice(dto: CreateNoticeDto) {
    const created = await this.noticeModel.create({
      title: dto.title,
      body: dto.body,
      pinned: dto.pinned ?? false,
    });
    return this.toNoticeResponse(created);
  }

  async getNotices() {
    const notices = await this.noticeModel
      .find()
      .sort({ pinned: -1, createdAt: -1 })
      .exec();
    return notices.map((notice) => this.toNoticeResponse(notice));
  }

  async updateNotice(noticeId: string, dto: UpdateNoticeDto) {
    const notice = await this.noticeModel
      .findById(parseObjectId(noticeId, NOTICE_NOT_FOUND))
      .exec();
    if (!notice) throw new NotFoundException(NOTICE_NOT_FOUND);

    if (dto.title !== undefined) notice.title = dto.title;
    if (dto.body !== undefined) notice.body = dto.body;
    if (dto.pinned !== undefined) notice.pinned = dto.pinned;

    const saved = await notice.save();
    return this.toNoticeResponse(saved);
  }

  async deleteNotice(noticeId: string) {
    const noticeObjectId = parseObjectId(noticeId, NOTICE_NOT_FOUND);
    const notice = await this.noticeModel.findById(noticeObjectId).exec();
    if (!notice) throw new NotFoundException(NOTICE_NOT_FOUND);
    await this.noticeModel.deleteOne({ _id: notice._id }).exec();
    return { success: true };
  }

  async createQuestion(dto: CreateQuestionDto) {
    const created = await this.questionModel.create({
      certificationType: dto.certificationType,
      title: dto.title,
      summary: dto.summary,
      questionCount: dto.questionCount,
      status: 'draft',
    });
    return this.toQuestionResponse(created);
  }

  async getQuestions() {
    const questions = await this.questionModel
      .find()
      .sort({ updatedAt: -1 })
      .exec();
    return questions.map((question) => this.toQuestionResponse(question));
  }

  async getPublicQuestions() {
    const questions = await findCompletePublishedWorkbooks(
      this.questionModel,
      this.questionItemModel,
    );
    return questions.map((question) => this.toPublicQuestionResponse(question));
  }

  async updateQuestion(questionId: string, dto: UpdateQuestionDto) {
    const question = await this.questionModel
      .findById(parseObjectId(questionId, WORKBOOK_NOT_FOUND))
      .exec();
    if (!question) throw new NotFoundException(WORKBOOK_NOT_FOUND);

    if (dto.certificationType !== undefined) {
      question.certificationType = dto.certificationType;
    }
    if (dto.title !== undefined) question.title = dto.title;
    if (dto.summary !== undefined) question.summary = dto.summary;
    if (dto.questionCount !== undefined) {
      question.questionCount = dto.questionCount;
    }
    if (dto.status !== undefined) question.status = dto.status;

    const saved = await question.save();
    const embeddingPending =
      saved.status !== 'draft'
        ? await this.recommendationsService.syncQuestionEmbeddingsForWorkbook(
            saved._id.toString(),
          )
        : false;
    return { ...this.toQuestionResponse(saved), embeddingPending };
  }

  async deleteQuestion(questionId: string) {
    const workbookId = parseObjectId(questionId, WORKBOOK_NOT_FOUND);
    const question = await this.questionModel.findById(workbookId).exec();
    if (!question) throw new NotFoundException(WORKBOOK_NOT_FOUND);

    await this.questionItemModel.deleteMany({ questionId: workbookId });
    await this.questionModel.deleteOne({ _id: question._id }).exec();
    await this.questionEmbeddingRepository.delete({
      workbookId: workbookId.toString(),
    });
    return { success: true };
  }

  async createQuestionItem(questionId: string, dto: CreateQuestionItemDto) {
    const workbookId = parseObjectId(questionId, WORKBOOK_NOT_FOUND);
    const question = await this.questionModel.findById(workbookId).exec();
    if (!question) throw new NotFoundException(WORKBOOK_NOT_FOUND);

    const lastItem = await this.questionItemModel
      .findOne({ questionId: workbookId })
      .sort({ questionNumber: -1 })
      .exec();
    const nextQuestionNumber = (lastItem?.questionNumber ?? 0) + 1;
    if (nextQuestionNumber > question.questionCount) {
      throw new BadRequestException(
        `문제집 최대 문항 수(${question.questionCount})를 초과할 수 없습니다.`,
      );
    }

    const created = await this.questionItemModel.create({
      questionId: question._id,
      questionNumber: nextQuestionNumber,
      questionDescription: dto.questionDescription,
      choices: dto.choices,
      answer: storedAnswerValue(dto.answer),
      hint: dto.hint,
      explanation: dto.explanation,
      difficulty: dto.difficulty,
      questionCategory: dto.questionCategory,
    });

    const embeddingPending =
      question.status !== 'draft'
        ? await this.recommendationsService.syncQuestionEmbeddingForItem(
            created,
          )
        : false;
    return { ...this.toQuestionItemResponse(created), embeddingPending };
  }

  async getQuestionItems(
    questionId: string,
    filter?: { accuracy?: 'low' | 'high'; minAttempts?: number },
  ) {
    const workbookId = parseObjectId(questionId, WORKBOOK_NOT_FOUND);
    const question = await this.questionModel.findById(workbookId).exec();
    if (!question) throw new NotFoundException(WORKBOOK_NOT_FOUND);

    const items = await this.questionItemModel
      .find({ questionId: workbookId })
      .sort({ questionNumber: 1 })
      .exec();
    const mapped = items.map((item) => this.toQuestionItemResponse(item));
    const stats = await this.itemStats.forQuestions(
      mapped.map((item) => item.id),
    );
    const visible = filterItemStats(mapped, stats, filter);
    return visible.map((item) => ({
      ...item,
      certificationType: question.certificationType,
      stats: stats.get(item.id) ?? {
        attemptCount: 0,
        correctCount: 0,
        accuracy: null,
        topWrongChoice: null,
        openReportCount: 0,
      },
    }));
  }

  async getPublicQuestionItems(questionId: string) {
    const workbookId = parseObjectId(questionId, WORKBOOK_NOT_FOUND);
    const published = await findCompletePublishedWorkbooks(
      this.questionModel,
      this.questionItemModel,
    );
    const workbook = published.find((row) => row._id.equals(workbookId));
    if (!workbook) throw new NotFoundException(WORKBOOK_NOT_FOUND);

    const items = await this.questionItemModel
      .find({ questionId: workbookId })
      .sort({ questionNumber: 1 })
      .exec();
    return items.map((item) => this.toPublicQuestionItemResponse(item));
  }

  async getPublicQuestionCategories() {
    const published = await findCompletePublishedWorkbooks(
      this.questionModel,
      this.questionItemModel,
    );
    if (published.length === 0) return [];
    const categories = await this.questionItemModel
      .distinct<string>('questionCategory', {
        questionId: { $in: published.map((workbook) => workbook._id) },
        questionCategory: { $exists: true, $ne: '' },
      })
      .exec();
    return toPublicCategoryNames(
      categories.filter(
        (category): category is string => typeof category === 'string',
      ),
    );
  }

  async getPublicQuestionItemsByCategory(category: string, limitRaw?: string) {
    const trimmedCategory = category.trim();
    if (!trimmedCategory) {
      throw new BadRequestException('유형을 입력해주세요.');
    }
    const safeLimit = parseLimit(limitRaw, 20, 100);
    const published = await findCompletePublishedWorkbooks(
      this.questionModel,
      this.questionItemModel,
    );
    if (published.length === 0) return [];

    const items = await this.questionItemModel
      .find({
        questionId: { $in: published.map((workbook) => workbook._id) },
        questionCategory: trimmedCategory,
      })
      .sort({ updatedAt: -1, questionNumber: 1 })
      .limit(safeLimit)
      .exec();

    return items.map((item, index) => ({
      ...this.toPublicQuestionItemResponse(item),
      questionNumber: index + 1,
      certificationType:
        published.find((workbook) => workbook._id.equals(item.questionId))
          ?.certificationType ?? null,
    }));
  }

  async updateQuestionItem(
    questionId: string,
    itemId: string,
    dto: UpdateQuestionItemDto,
  ) {
    const workbookId = parseObjectId(questionId, WORKBOOK_NOT_FOUND);
    const question = await this.questionModel.findById(workbookId).exec();
    if (!question) throw new NotFoundException(WORKBOOK_NOT_FOUND);

    const item = await this.questionItemModel
      .findOne({
        _id: parseObjectId(itemId, ITEM_NOT_FOUND),
        questionId: workbookId,
      })
      .exec();
    if (!item) throw new NotFoundException(ITEM_NOT_FOUND);

    if (dto.questionDescription !== undefined) {
      item.questionDescription = dto.questionDescription;
    }
    if (dto.choices !== undefined) item.choices = dto.choices;
    if (dto.answer !== undefined) item.answer = storedAnswerValue(dto.answer);
    if (dto.hint !== undefined) item.hint = dto.hint;
    if (dto.explanation !== undefined) item.explanation = dto.explanation;
    if (dto.difficulty !== undefined) item.difficulty = dto.difficulty;
    if (dto.questionCategory !== undefined) {
      item.questionCategory = dto.questionCategory;
    }

    const saved = await item.save();
    const embeddingPending =
      question.status !== 'draft'
        ? await this.recommendationsService.syncQuestionEmbeddingForItem(saved)
        : false;
    return { ...this.toQuestionItemResponse(saved), embeddingPending };
  }

  async deleteQuestionItem(questionId: string, itemId: string) {
    const workbookId = parseObjectId(questionId, WORKBOOK_NOT_FOUND);
    const question = await this.questionModel.findById(workbookId).exec();
    if (!question) throw new NotFoundException(WORKBOOK_NOT_FOUND);

    const itemObjectId = parseObjectId(itemId, ITEM_NOT_FOUND);
    const item = await this.questionItemModel
      .findOne({ _id: itemObjectId, questionId: workbookId })
      .exec();
    if (!item) throw new NotFoundException(ITEM_NOT_FOUND);

    const deletedNumber = item.questionNumber;
    await this.questionItemModel.deleteOne({ _id: item._id }).exec();
    await this.questionItemModel
      .updateMany(
        {
          questionId: workbookId,
          questionNumber: { $gt: deletedNumber },
        },
        { $inc: { questionNumber: -1 } },
      )
      .exec();
    await this.questionEmbeddingRepository.delete({
      questionId: item._id.toString(),
    });
    return { success: true };
  }
}
