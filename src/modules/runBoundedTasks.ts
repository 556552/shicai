export async function runBoundedTasks<T, R>(
  items: readonly T[],
  concurrency: number,
  task: (item: T, index: number) => Promise<R>,
) {
  const results = new Array<R>(items.length)
  let nextIndex = 0
  // 中文注释：结果保持输入顺序，仅限制同时在途请求数，避免大批量操作挤占连接池。
  const worker = async () => {
    while (nextIndex < items.length) {
      const index = nextIndex
      nextIndex += 1
      results[index] = await task(items[index], index)
    }
  }
  await Promise.all(Array.from(
    { length: Math.min(items.length, Math.max(1, Math.trunc(concurrency) || 1)) },
    () => worker(),
  ))
  return results
}
