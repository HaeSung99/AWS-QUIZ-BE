import { INestApplication } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import { ExtractJwt, Strategy } from 'passport-jwt';
import request from 'supertest';
import { AttemptsService } from './analytics/attempts.service';
import { RecommendationsService } from './analytics/recommendations.service';
import { StatsService } from './analytics/stats.service';
import { AdminService } from './admin/admin.service';
import { PublicController } from './admin/public.controller';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { ExamService } from './exam/exam.service';
import { QuestionReportService } from './reports/question-report.service';
import { ReviewService } from './review/review.service';
import {
  toPublicAccuracy,
  toPublicCategoryNames,
  toPublicWorkbook,
} from './admin/public-catalog';

const SECRET = 'login-required-test-secret';

class TestJwtStrategy extends PassportStrategy(Strategy) {
  constructor() {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: SECRET,
    });
  }

  validate(payload: { sub: number; role: 'user' | 'admin' }) {
    return payload;
  }
}

const QUESTION_LEAK_KEYS = [
  'questionDescription',
  'choices',
  'answer',
  'explanation',
  'hint',
  'answerCount',
  'correctAnswer',
];

function leakedKeys(value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  return QUESTION_LEAK_KEYS.filter((key) =>
    Object.prototype.hasOwnProperty.call(value, key),
  );
}

function httpServer(app: INestApplication) {
  return app.getHttpServer() as Parameters<typeof request>[0];
}

describe('문제 풀이 로그인', () => {
  let app: INestApplication;
  let token: string;

  const workbook = {
    id: 'workbook-1',
    certificationType: 'SAA-C03',
    title: '연습 문제집',
    summary: '목록에 보이는 설명',
    questionCount: 2,
    createdAt: '2026-12-16T00:00:00.000Z',
    updatedAt: '2026-12-16T00:00:00.000Z',
    questionDescription: '이 본문은 목록에 나오면 안 된다',
    choices: ['가', '나'],
    answer: ['가'],
    explanation: '해설',
    hint: '힌트',
    answerCount: 1,
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: SECRET })],
      controllers: [PublicController, AuthController],
      providers: [
        TestJwtStrategy,
        { provide: AuthService, useValue: {} },
        {
          provide: AttemptsService,
          useValue: { recordWorkbookAttempt: jest.fn() },
        },
        { provide: RecommendationsService, useValue: {} },
        { provide: ExamService, useValue: { submit: jest.fn() } },
        { provide: ReviewService, useValue: {} },
        { provide: QuestionReportService, useValue: {} },
        {
          provide: AdminService,
          useValue: {
            getNotices: jest.fn().mockResolvedValue([
              {
                id: 'notice-1',
                title: '공지',
                body: '공지 본문',
                pinned: false,
                createdAt: '2026-12-16T00:00:00.000Z',
              },
            ]),
            getPublicQuestions: jest.fn().mockResolvedValue([workbook]),
            getPublicQuestionCategories: jest
              .fn()
              .mockResolvedValue(
                toPublicCategoryNames(['저장', '저장', '네트워크']),
              ),
            getPublicQuestionItems: jest.fn().mockResolvedValue([
              {
                id: 'item-1',
                questionDescription: '연습 문항',
                choices: ['가', '나'],
                answerCount: 1,
              },
            ]),
            getPublicQuestionItemsByCategory: jest.fn().mockResolvedValue([
              {
                id: 'item-1',
                questionDescription: '유형 문항',
                choices: ['가', '나'],
                answerCount: 2,
              },
            ]),
          },
        },
        {
          provide: StatsService,
          useValue: {
            getWorkbookAccuracy: jest.fn().mockResolvedValue([
              {
                workbookId: 'workbook-1',
                title: '연습 문제집',
                accuracy: 50,
                attemptCount: 4,
                questionDescription: '본문',
                answer: ['가'],
              },
            ]),
            trackVisit: jest.fn(),
          },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
    token = moduleRef.get(JwtService).sign({
      sub: 5,
      email: 'learner@quiz.local',
      name: '학습자',
      role: 'user',
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('비로그인 문항 조회와 없어진 채점은 401 또는 404다', async () => {
    const server = httpServer(app);
    await request(server).get('/public/workbooks/workbook-1/items').expect(401);
    await request(server)
      .get('/public/questions/by-category?category=저장')
      .expect(401);
    await request(server)
      .post('/auth/me/workbook-attempts')
      .send({
        mode: 'category',
        answers: [{ questionId: 'item-1', selected: '가' }],
      })
      .expect(401);
    await request(server)
      .post('/auth/me/exams/exam-1/submit')
      .send({ answers: [{ questionId: 'item-1', selected: '가' }] })
      .expect(401);
    await request(server)
      .post('/public/quiz/grade')
      .send({ answers: [{ questionId: 'item-1', selected: '가' }] })
      .expect(404);
  });

  it('로그인한 문항 조회는 본문을 주고 정답은 주지 않는다', async () => {
    const items = await request(httpServer(app))
      .get('/public/workbooks/workbook-1/items')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const body = items.body as Array<{
      questionDescription: string;
      answerCount: number;
      answer?: unknown;
      explanation?: unknown;
    }>;
    expect(body[0]?.questionDescription).toBe('연습 문항');
    expect(body[0]?.answerCount).toBe(1);
    expect(body[0]?.answer).toBeUndefined();
    expect(body[0]?.explanation).toBeUndefined();
  });

  it('공개 목록에는 문항 본문과 정답이 없다', async () => {
    const server = httpServer(app);
    const workbooks = await request(server)
      .get('/public/workbooks')
      .expect(200);
    const workbookBody = workbooks.body as unknown[];
    expect(workbookBody).toEqual([toPublicWorkbook(workbook)]);
    expect(leakedKeys(workbookBody[0])).toEqual([]);

    const accuracy = await request(server)
      .get('/public/workbooks/accuracy')
      .expect(200);
    const accuracyBody = accuracy.body as unknown[];
    expect(accuracyBody).toEqual([
      toPublicAccuracy({
        workbookId: 'workbook-1',
        title: '연습 문제집',
        accuracy: 50,
        attemptCount: 4,
      }),
    ]);
    expect(leakedKeys(accuracyBody[0])).toEqual([]);

    const categories = await request(server)
      .get('/public/question-categories')
      .expect(200);
    expect(categories.body).toEqual(['네트워크', '저장']);
    expect(JSON.stringify(categories.body)).not.toContain(
      'questionDescription',
    );
    expect(JSON.stringify(categories.body)).not.toContain('answer');

    const notices = await request(server).get('/public/notices').expect(200);
    const noticeBody = notices.body as Array<{ title: string }>;
    expect(noticeBody[0]?.title).toBe('공지');
    expect(leakedKeys(noticeBody[0])).toEqual([]);
  });

  it('학습 달력은 로그인 없이 401, 잘못된 달은 400이다', async () => {
    const server = httpServer(app);
    await request(server).get('/auth/me/study-calendar').expect(401);
    const invalid = await request(server)
      .get('/auth/me/study-calendar?month=2026-13')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
    const body = invalid.body as { message?: string };
    expect(body.message).toContain('YYYY-MM');
  });
});
