export function enqueueCancelableTask<T>(
  previous: Promise<unknown>,
  task: () => Promise<T>,
  isCancelled: () => boolean,
) {
  // 中文注释：任务真正获得队列执行权时再检查取消状态，卸载组件留下的排队任务不会再加载 Mermaid 或阻塞后续图表。
  const run = () => isCancelled() ? Promise.resolve<T | null>(null) : task()
  const result = previous.then(run, run)
  return {
    result,
    tail: result.then(() => undefined, () => undefined),
  }
}
