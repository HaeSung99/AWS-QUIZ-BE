/** 임베딩 실패는 저장을 되돌리지 않고, 추천 색인이 남았다는 표시만 한다. */
export async function embeddingPending(
  task: () => Promise<unknown>,
): Promise<boolean> {
  try {
    await task();
    return false;
  } catch {
    return true;
  }
}
