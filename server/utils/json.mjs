import { isPlainObject } from './validation.mjs'

// 中文注释：是什么：容错解析 JSON 对象；为什么：数据库中的 JSON 字段可能为空或被旧版本写入非法内容；用处：读取配置、元数据、快照等对象字段；目的：把解析失败统一收敛为 null。
export function parseJsonObject(value) {
  if (!value) return null
  try {
    const parsed = typeof value === 'string' || Buffer.isBuffer(value) ? JSON.parse(value.toString()) : value
    return isPlainObject(parsed) ? parsed : null
  } catch {
    return null
  }
}

// 中文注释：是什么：把可选值序列化为 JSON 文本；为什么：数据库 JSON 字段用 null 表示未设置；用处：写入审计、配置、元数据和 checkpoint；目的：避免 undefined 被误写成字符串。
export function jsonText(value) {
  if (value === undefined || value === null) return null
  return JSON.stringify(value)
}

// 中文注释：是什么：容错解析字符串数组；为什么：标签等字段需要把旧数据、空值和非法 JSON 都安全处理；用处：读取 tags_json 和风险标记列表；目的：统一数组元素清洗与小写化。
export function parseJsonStringArray(value) {
  if (!value) return []
  try {
    const parsed = typeof value === 'string' || Buffer.isBuffer(value) ? JSON.parse(value.toString()) : value
    return Array.isArray(parsed)
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前集合清洗步骤封装为可传入函数；用处：统一修剪数组元素；目的：让字符串数组解析后的格式保持一致。
      ? parsed.map((item) => `${item}`.trim().toLowerCase()).filter(Boolean)
      : []
  } catch {
    return []
  }
}
