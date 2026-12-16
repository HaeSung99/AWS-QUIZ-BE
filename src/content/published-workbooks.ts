import { Model, Types } from 'mongoose';
import { QuestionItemDocument } from '../admin/schemas/question-item.schema';
import { QuestionDocument } from '../admin/schemas/question.schema';

type ItemCount = { _id: Types.ObjectId; count: number };

/**
 * 게시됨(status !== draft)이고 등록 문항 수가 questionCount 이상인 문제집.
 * 목록, 공개 풀이, 추천, 오늘의 문제가 이 결과만 쓴다.
 */
export async function findCompletePublishedWorkbooks(
  questionModel: Model<QuestionDocument>,
  itemModel: Model<QuestionItemDocument>,
  certificationType?: string | null,
): Promise<QuestionDocument[]> {
  const filter: {
    status: { $ne: 'draft' };
    certificationType?: string;
  } = { status: { $ne: 'draft' } };
  if (certificationType) {
    filter.certificationType = certificationType;
  }

  const workbooks = await questionModel
    .find(filter)
    .sort({ updatedAt: -1, createdAt: -1 })
    .exec();
  if (workbooks.length === 0) return [];

  const counts = await itemModel
    .aggregate<ItemCount>([
      {
        $match: {
          questionId: { $in: workbooks.map((workbook) => workbook._id) },
        },
      },
      { $group: { _id: '$questionId', count: { $sum: 1 } } },
    ])
    .exec();
  const countMap = new Map(counts.map((row) => [String(row._id), row.count]));

  return workbooks.filter(
    (workbook) =>
      (countMap.get(String(workbook._id)) ?? 0) >= workbook.questionCount,
  );
}

export async function loadCompletePublishedItems(
  questionModel: Model<QuestionDocument>,
  itemModel: Model<QuestionItemDocument>,
  certificationType?: string | null,
): Promise<{
  workbooks: QuestionDocument[];
  items: QuestionItemDocument[];
}> {
  const workbooks = await findCompletePublishedWorkbooks(
    questionModel,
    itemModel,
    certificationType,
  );
  if (workbooks.length === 0) return { workbooks, items: [] };

  const items = await itemModel
    .find({ questionId: { $in: workbooks.map((workbook) => workbook._id) } })
    .sort({ updatedAt: -1, questionNumber: 1 })
    .exec();
  return { workbooks, items };
}
