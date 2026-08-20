export function materialRelationErrorText(error: unknown, fallback = '操作失败') {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : fallback
  const requestId = message.match(/（请求 ID：[^）]+）/)?.[0] ?? ''
  if (/mysqli?d?_stmt_execute|Incorrect arguments to mysqli/i.test(message)) {
    return `关系数据暂时无法读取，请刷新后重试${requestId}`
  }
  if (/no such table|doesn't exist|unknown column/i.test(message)) {
    return `关系功能尚未完成升级，请稍后重试${requestId}`
  }
  return message || fallback
}

export function relationRequestId() {
  const suffix = typeof crypto?.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  return `relation-${suffix}`.slice(0, 80)
}

export function nodeLabel(node: { id: number; title: string | null; valuePreview?: string }) {
  return node.title?.trim() || node.valuePreview?.trim() || `素材 #${node.id}`
}
