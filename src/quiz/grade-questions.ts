import { BadRequestException } from '@nestjs/common';
import { Model, Types } from 'mongoose';
import { QuestionItemDocument } from '../admin/schemas/question-item.schema';
import { QuestionDocument } from '../admin/schemas/question.schema';
import { QuizAnswerDto } from './answer.dto';

export type GradeResultItem = {
  questionId: string;
  selected: string | null;
  correctAnswer: string;
  isCorrect: boolean;
  explanation: string;
};

export type GradedQuestion = GradeResultItem & {
  workbookId: string;
  certificationType: string | null;
  questionCategory: string;
  difficulty: string;
};

export type GradeOutcome = {
  total: number;
  correctCount: number;
  results: GradeResultItem[];
  graded: GradedQuestion[];
};

export function answersMatch(
  selected: string | null | undefined,
  correctAnswer: string,
): boolean {
  return (selected ?? '').trim() === correctAnswer.trim();
}

export function explanationText(item: {
  explanation?: string | null;
  hint?: string | null;
}): string {
  const explanation = item.explanation?.trim();
  if (explanation) return explanation;
  return item.hint?.trim() || '';
}

function parseAnswerId(questionId: string): Types.ObjectId {
  const normalized = questionId.trim().toLowerCase();
  if (!/^[a-f0-9]{24}$/.test(normalized)) {
    throw new BadRequestException('문항 id가 올바르지 않습니다.');
  }
  return new Types.ObjectId(normalized);
}

/**
 * 게시된 문제집의 문항만 서버 정답으로 채점한다. 저장하지 않는다.
 * answers[].questionId 는 문항 _id 다.
 */
export async function gradePublishedAnswers(
  questionItemModel: Model<QuestionItemDocument>,
  questionModel: Model<QuestionDocument>,
  answers: QuizAnswerDto[],
): Promise<GradeOutcome> {
  if (answers.length === 0) {
    throw new BadRequestException('채점할 문항이 없습니다.');
  }

  const ids = answers.map((answer) => parseAnswerId(answer.questionId));
  const items = await questionItemModel.find({ _id: { $in: ids } }).exec();
  const itemMap = new Map(items.map((item) => [item._id.toString(), item]));

  const workbookIds = [
    ...new Set(items.map((item) => item.questionId.toString())),
  ]
    .filter((id) => /^[a-f0-9]{24}$/.test(id))
    .map((id) => new Types.ObjectId(id));
  const workbooks = workbookIds.length
    ? await questionModel
        .find({ _id: { $in: workbookIds } })
        .select({ certificationType: 1, status: 1 })
        .exec()
    : [];
  const workbookMap = new Map(
    workbooks.map((workbook) => [workbook._id.toString(), workbook]),
  );

  const graded: GradedQuestion[] = answers.map((answer) => {
    const questionId = answer.questionId.trim().toLowerCase();
    const item = itemMap.get(questionId);
    if (!item) {
      throw new BadRequestException('문항을 찾을 수 없습니다.');
    }
    const workbook = workbookMap.get(item.questionId.toString());
    if (!workbook || workbook.status === 'draft') {
      throw new BadRequestException('채점할 수 없는 문항입니다.');
    }
    const selected = answer.selected ?? null;
    const correctAnswer = item.answer;
    return {
      questionId,
      workbookId: item.questionId.toString(),
      certificationType: workbook.certificationType ?? null,
      questionCategory: item.questionCategory,
      difficulty: item.difficulty,
      selected,
      correctAnswer,
      isCorrect: answersMatch(selected, correctAnswer),
      explanation: explanationText(item),
    };
  });

  return {
    total: graded.length,
    correctCount: graded.filter((row) => row.isCorrect).length,
    results: graded.map(
      ({ questionId, selected, correctAnswer, isCorrect, explanation }) => ({
        questionId,
        selected,
        correctAnswer,
        isCorrect,
        explanation,
      }),
    ),
    graded,
  };
}
