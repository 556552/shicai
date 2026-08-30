export async function runBoundedTasks<T, R>(
  items: readonly T[],
  concurrency: number,
  task: (item: T, index: number) => Promise<R>,
) {
  const results = new Array<R>(items.length)
  let nextIndex = 0
  let failure: { error: unknown } | null = null
  // 中文注释：结果保持输入顺序，仅限制同时在途请求数，避免大批量操作挤占连接池。
  const worker = async () => {
    while (!failure && nextIndex < items.length) {
      const index = nextIndex
      nextIndex += 1
      try {
        results[index] = await task(items[index], index)
      } catch (error) {
        // 中文注释：首个失败后停止领取新任务，但等待已在途任务收口，避免调用方误以为副作用已经结束。
        failure ??= { error }
      }
    }
  }
  await Promise.all(Array.from(
    { length: Math.min(items.length, Math.max(1, Math.trunc(concurrency) || 1)) },
    () => worker(),
  ))
  const settledFailure = failure as { error: unknown } | null
  if (settledFailure) throw settledFailure.error
  return results
}
