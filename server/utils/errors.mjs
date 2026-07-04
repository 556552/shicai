// 中文注释：是什么：统一提取错误消息；为什么：catch 中可能收到非 Error 值；用处：接口响应、日志和运维状态展示；目的：避免重复 instanceof Error 判断。
export function errorMessage(error) {
  return error instanceof Error ? error.message : '操作失败'
}

// 中文注释：是什么：创建带 HTTP 状态码的错误；为什么：请求体解析和接口校验需要向统一 catch 传递状态码；用处：JSON 解析失败、请求体过大等 HTTP 错误；目的：保持错误响应格式一致。
export function httpError(message, statusCode = 400) {
  const error = new Error(message)
  error.statusCode = statusCode
  return error
}
