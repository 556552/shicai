export const IMPORT_REPORT_VIRTUAL_THRESHOLD = 350
export const IMPORT_REPORT_ROW_HEIGHT = 92
export const IMPORT_REPORT_OVERSCAN = 8
export const RANDOM_SIMULATION_MAX_ITERATIONS = 5000
export const RANDOM_SIMULATION_BATCH_SIZE = 100
// 临时输入与格式化共用容量，轻量常量不依赖按需加载的临时素材模块。
export const TEMPORARY_TEXT_LIMIT = 8 * 1024 * 1024
const previewLimit = (value: unknown, fallback: number, max: number) => {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? Math.min(max, Math.max(1, Math.floor(number))) : fallback
}
// 模板输出很短也可能反复展开空字段；工作量预算支持按部署配置，限制极端主线程占用。
export const TEMPORARY_TEMPLATE_MAX_OPERATIONS = previewLimit(import.meta.env.VITE_TEMPORARY_TEMPLATE_MAX_OPERATIONS, 100_000, 1_000_000)
// 详情回退只保留少量在途请求，避免大批结果挤占连接池。
export const RESULT_MEDIA_LOAD_CONCURRENCY = previewLimit(import.meta.env.VITE_RESULT_MEDIA_LOAD_CONCURRENCY, 3, 6)
// 中型素材库也只挂载可见预览，避免一次性解析几十条 Markdown。
export const MATERIAL_VIRTUAL_THRESHOLD = previewLimit(import.meta.env.VITE_MATERIAL_VIRTUAL_THRESHOLD, 24, Number.MAX_SAFE_INTEGER)
// 多行预览同时挂载：单行公式/正文预算收紧，超限保留原文并继续提供完整详情入口。
export const MATERIAL_PREVIEW_RICH_MAX_CHARS = previewLimit(import.meta.env.VITE_MATERIAL_PREVIEW_RICH_MAX_CHARS, 2400, 12000)
export const MATERIAL_PREVIEW_MAX_MATH_EXPRESSIONS = previewLimit(import.meta.env.VITE_MATERIAL_PREVIEW_MAX_MATH_EXPRESSIONS, 24, 2000)
// 历史行预览走 Markdown，比纯 <pre> 贵；阈值低于分页 80 条，避免首屏一次挂满渲染器。
export const HISTORY_VIRTUAL_THRESHOLD = 16
// 语录管理器超过阈值才虚拟化；行高包含语录行尾部的 8px 间距。
export const QUOTE_VIRTUAL_THRESHOLD = 80
export const QUOTE_VIRTUAL_ROW_HEIGHT = 112
// 变高复习卡片分批显示，首屏挂载量沿用原队列阈值。
export const MEMORY_REVIEW_PAGE_SIZE = 40
export const MEMORY_UPCOMING_VIRTUAL_THRESHOLD = 12
export const MEMORY_UPCOMING_ROW_HEIGHT = 72
export const MATERIAL_VIRTUAL_ROW_HEIGHT = 210
export const MATERIAL_VIRTUAL_MOBILE_ROW_HEIGHT = 338
export const HISTORY_VIRTUAL_ROW_HEIGHT = 312
export const EXAM_VIRTUAL_THRESHOLD = 24
export const EXAM_VIRTUAL_ROW_HEIGHT = 49
export const KNOWLEDGE_VIRTUAL_THRESHOLD = 24
export const KNOWLEDGE_VIRTUAL_ROW_HEIGHT = 76
export const IMPORT_SESSION_POLL_MS = 5000
export const IMPORT_SESSION_IDLE_POLL_MS = 30000
export const IMPORT_SESSION_FAILURE_BACKOFF_MS = 30000
export const MANAGED_BACKUP_POLL_MS = 10000
export const READING_PROGRESS_SAVE_DELAY_MS = 650
export const READING_TTS_PROGRESS_SAVE_INTERVAL_MS = 5000
// 智能分隔调参会对整篇文档重新分段，停手后再算一次即可。
export const SMART_SEPARATOR_PREVIEW_DEBOUNCE_MS = 250
// 正文内查找要遍历全部文本节点并拼出整篇正文，逐键检索在长文上会吃掉大量主线程时间。
export const FIND_IN_PAGE_DEBOUNCE_MS = 200
// 导入预览搜索需要扫描所有标题、正文与来源，输入停顿后再提交筛选。
export const DOCUMENT_PREVIEW_SEARCH_DEBOUNCE_MS = 180
export const PDF_DISPLAY_PREVIEW_DEBOUNCE_MS = 180
// 反馈状态 JSON.stringify + localStorage.setItem 是同步写；连续记录时用节流合并落盘，
// 崩溃丢失窗口恒定。不要改成防抖，否则连点会被无限推迟。
export const FEEDBACK_PERSIST_THROTTLE_MS = 200
// 草稿持续编辑时周期同步，避免逐键请求或一直防抖而不落盘。
export const CLIPBOARD_SYNC_THROTTLE_MS = 1000
export const CLIPBOARD_REFRESH_MS = 30000

export type PoolRiskState = {
  availableCount: number
  uniqueCount: number
  warnings: string[]
  errors: string[]
}
