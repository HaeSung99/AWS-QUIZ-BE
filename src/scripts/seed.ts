/**
 * 로컬 개발 전용. `NODE_ENV=development` 가 아니면 실행하지 않는다.
 * 예시 문항은 이 파일을 위해 직접 적은 것이며, 시험 덤프가 아니다.
 *
 *   npm run seed
 */
import mongoose from 'mongoose';
import { env } from '../env';

const TITLE = '로컬 시드 문제집';

async function main() {
  if (env.nodeEnv !== 'development') {
    throw new Error('seed는 NODE_ENV=development 에서만 실행할 수 있습니다.');
  }

  await mongoose.connect(env.mongodbUri);
  const questions = mongoose.connection.collection('questions');
  const items = mongoose.connection.collection('question_items');
  const existing = await questions.findOne({ title: TITLE });
  if (existing) {
    console.log(`이미 있습니다: ${String(existing._id)}`);
    await mongoose.disconnect();
    return;
  }

  const now = new Date();
  const workbook = await questions.insertOne({
    certificationType: 'SAA-C03',
    title: TITLE,
    summary: '로컬 개발 확인용으로 직접 적은 두 문항입니다.',
    questionCount: 2,
    status: 'published',
    createdAt: now,
    updatedAt: now,
  });
  await items.insertMany([
    {
      questionId: workbook.insertedId,
      questionNumber: 1,
      questionDescription: '연습용 표지 상자 색은?',
      choices: ['파랑', '빨강', '없음'],
      answer: '파랑',
      hint: '시드 예시입니다.',
      explanation: '이 문항은 로컬 시드용으로 만든 예시입니다.',
      difficulty: '하',
      questionCategory: '시드',
      createdAt: now,
      updatedAt: now,
    },
    {
      questionId: workbook.insertedId,
      questionNumber: 2,
      questionDescription: '연습용으로 고를 수 있는 색은? (복수)',
      choices: ['파랑', '노랑', '검정'],
      answer: ['파랑', '노랑'],
      hint: '두 개입니다.',
      explanation: '파랑과 노랑만 정답인 예시입니다.',
      difficulty: '중',
      questionCategory: '시드',
      createdAt: now,
      updatedAt: now,
    },
  ]);
  console.log(`시드 문제집 ${String(workbook.insertedId)}`);
  await mongoose.disconnect();
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
