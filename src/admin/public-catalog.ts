/** 문제집 목록에 남기는 메타데이터. 문항 본문과 정답은 넣지 않는다. */
export function toPublicWorkbook(row: {
  id: string;
  certificationType: string;
  title: string;
  summary: string;
  questionCount: number;
  createdAt: string | null;
  updatedAt: string | null;
}) {
  return {
    id: row.id,
    certificationType: row.certificationType,
    title: row.title,
    summary: row.summary,
    questionCount: row.questionCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** 문제집 정답률 목록. 제목과 집계만 남긴다. */
export function toPublicAccuracy(row: {
  workbookId: string;
  title: string;
  accuracy: number;
  attemptCount: number;
}) {
  return {
    workbookId: row.workbookId,
    title: row.title,
    accuracy: row.accuracy,
    attemptCount: row.attemptCount,
  };
}

/** 공개 유형 목록. 이름만 남긴다. */
export function toPublicCategoryNames(categories: string[]) {
  return [
    ...new Set(
      categories
        .filter((category) => typeof category === 'string')
        .map((category) => category.trim())
        .filter((category) => category.length > 0),
    ),
  ].sort((a, b) => a.localeCompare(b, 'ko'));
}
