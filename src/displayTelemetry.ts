/**
 * 展示链路的耗时埋点。
 *
 * 性能监控此前只覆盖 Web Vitals 与长任务：线上卡顿能被发现，却定位不到是哪一环慢——正文解析、代码高亮
 * 还是图表出图。这里给三处重活各留一个计时点。
 *
 * 落点用标准的 performance.measure，监控层统一 observe('measure') 收集：埋点侧不依赖监控模块，监控没
 * 启用时这些调用也只是往浏览器的性能面板里留下标记，方便本地排查。
 */

const MEASURE_PREFIX = 'shicai:display:'

export type DisplayTaskName = 'markdown-render' | 'code-highlight' | 'mermaid-render'

/** 把 measure 名字还原成任务名；非本模块的 measure 返回 null。 */
export function displayTaskFromMeasureName(name: string): DisplayTaskName | null {
  if (!name.startsWith(MEASURE_PREFIX)) return null
  const task = name.slice(MEASURE_PREFIX.length)
  return task === 'markdown-render' || task === 'code-highlight' || task === 'mermaid-render' ? task : null
}

/** 记录一段已经量好的耗时。React 的渲染阶段没法包在回调里，只能自己掐表再报进来。 */
export function recordDisplayDuration(task: DisplayTaskName, durationMs: number) {
  if (typeof performance === 'undefined' || typeof performance.measure !== 'function') return
  if (!Number.isFinite(durationMs) || durationMs <= 0) return
  const name = `${MEASURE_PREFIX}${task}`
  try {
    const end = performance.now()
    // 同名条目只留最新一条，长会话里不会把性能缓冲区堆满。已经回调出去的数据不受影响。
    performance.clearMeasures?.(name)
    performance.measure(name, { start: Math.max(0, end - durationMs), end })
  } catch {
    // 计时本身绝不能影响渲染。
  }
}

/** 给异步的重活计时（代码高亮、图表出图）。 */
export async function measureDisplayTask<T>(task: DisplayTaskName, run: () => Promise<T>): Promise<T> {
  const started = typeof performance === 'undefined' ? 0 : performance.now()
  try {
    return await run()
  } finally {
    if (started) recordDisplayDuration(task, performance.now() - started)
  }
}
