export type ChatDocumentSection = { title: string; content: string }

type ChatRecord = Record<string, unknown>
type ChatLimits = { maxOutputChars: number; maxStructuredRows: number; maxStructuredDepth?: number }
type MetadataField = [label: string, keys: string[]]

function record(value: unknown): ChatRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as ChatRecord
    : null
}

function scalar(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : ''
}

function messageRole(message: ChatRecord): string {
  return scalar(message.role) || scalar(message.sender) || scalar(record(message.author)?.role)
}

function conversationMessages(value: unknown): unknown[] | null {
  const conversation = record(value)
  if (!conversation) return null
  if (Array.isArray(conversation.chat_messages)) return conversation.chat_messages as unknown[]
  if (!Array.isArray(conversation.messages)) return null
  const messages = conversation.messages
  // 通用 messages 也可能是业务通知；只有角色和正文同时存在才视为聊天。
  const identified = messages.some((value) => {
    const message = record(value)
    return message && messageRole(message) && ('text' in message || 'content' in message)
  })
  return identified ? messages : null
}

function heading(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').replace(/[\\`*_[\]<>#]/g, '\\$&')
}

/** 工具参数和历史指令只作为文本保存，围栏长于原文中的反引号，避免源码逃出围栏。 */
function fencedBlock(text: string, language: string): string {
  let width = 3
  for (const match of text.matchAll(/`+/g)) width = Math.max(width, match[0].length + 1)
  const fence = '`'.repeat(width)
  return `${fence}${language}\n${text}\n${fence}`
}

/** 返回 null 时由既有通用 JSON 导入处理，混合数组不会被部分识别后丢弃。 */
export function chatExportSections(parsed: unknown, limits: ChatLimits): ChatDocumentSection[] | null {
  const root = record(parsed)
  const values = Array.isArray(parsed) ? parsed : Array.isArray(root?.conversations) ? root.conversations : [parsed]
  if (!values.length || !values.every((value) => conversationMessages(value) !== null)) return null

  let rowCount = 0
  let outputChars = 0
  const sections: ChatDocumentSection[] = []
  const countRows = (count = 1) => {
    rowCount += count
    if (rowCount > limits.maxStructuredRows) throw new Error('JSON 条目数量过多，请拆分后导入')
  }
  const countChars = (count: number) => {
    outputChars += count
    if (outputChars > limits.maxOutputChars) throw new Error('JSON 文本内容过大，请拆分后导入')
  }
  const maxDepth = Number.isFinite(limits.maxStructuredDepth)
    ? Math.max(1, Math.floor(limits.maxStructuredDepth!)) : 64
  const jsonBlock = (value: unknown): string => {
    let jsonChars = 0
    let fenceWidth = 3
    const checkSize = () => {
      // JSON 围栏、语言名、换行和前置段落间隔也要在序列化前预留。
      if (outputChars + jsonChars + 2 * fenceWidth + 8 > limits.maxOutputChars) {
        throw new Error('JSON 文本内容过大，请拆分后导入')
      }
    }
    const addSize = (count: number) => { jsonChars += count; checkSize() }
    const stringSize = (text: string) => {
      addSize(text.length + 2)
      let ticks = 0
      for (let index = 0; index < text.length; index += 1) {
        const code = text.charCodeAt(index)
        ticks = code === 96 ? ticks + 1 : 0
        if (ticks >= fenceWidth) { fenceWidth = ticks + 1; checkSize() }
        if (code === 34 || code === 92 || code === 8 || code === 9 || code === 10 || code === 12 || code === 13) addSize(1)
        else if (code < 32
          || (code >= 0xd800 && code <= 0xdbff && !(text.charCodeAt(index + 1) >= 0xdc00 && text.charCodeAt(index + 1) <= 0xdfff))
          || (code >= 0xdc00 && code <= 0xdfff && !(text.charCodeAt(index - 1) >= 0xd800 && text.charCodeAt(index - 1) <= 0xdbff))) addSize(5)
      }
    }
    // 迭代预检所有嵌套字段，先限制条目、深度和精确字符量，再生成 pretty JSON。
    const stack = [{ value, depth: 0 }]
    while (stack.length) {
      const current = stack.pop()!
      if (current.depth > maxDepth) throw new Error('JSON 嵌套层级过深，请简化后导入')
      if (typeof current.value === 'string') stringSize(current.value)
      else if (typeof current.value === 'number') addSize(Number.isFinite(current.value) ? String(current.value).length : 4)
      else if (typeof current.value === 'boolean') addSize(current.value ? 4 : 5)
      else if (current.value === null || current.value === undefined) addSize(4)
      else if (typeof current.value === 'object') {
        const array = Array.isArray(current.value)
        const object = current.value as ChatRecord
        const keys = array ? [] : Object.keys(object).filter((key) => !['undefined', 'function', 'symbol'].includes(typeof object[key]))
        const length = array ? (current.value as unknown[]).length : keys.length
        countRows(length)
        addSize(length ? 4 + current.depth * 2 + length * (current.depth + 1) * 2 + (length - 1) * 2 : 2)
        for (let index = 0; index < length; index += 1) {
          if (!array) { stringSize(keys[index]); addSize(2) }
          stack.push({ value: array ? (current.value as unknown[])[index] : object[keys[index]], depth: current.depth + 1 })
        }
      } else throw new Error('JSON 内容包含不支持的值')
    }
    return fencedBlock(JSON.stringify(value, null, 2) ?? 'null', 'json')
  }

  for (const value of values) {
    countRows()
    const conversation = record(value)!
    const messages = conversationMessages(conversation)!
    countRows(messages.length)
    const messagesKey = Array.isArray(conversation.chat_messages) ? 'chat_messages' : 'messages'
    const title = scalar(conversation.title) || scalar(conversation.name) || `对话 ${sections.length + 1}`
    const parts: string[] = []
    // 与导入文档的会话间连接符一致，标题和所有格式化开销都纳入同一预算。
    if (sections.length) countChars(2)
    const append = (text: string) => {
      if (!text) return
      countChars(text.length + (parts.length ? 2 : 0))
      parts.push(text)
    }
    const metadata = (source: ChatRecord, fields: MetadataField[], omitted: string[]) => {
      const consumed = new Set(omitted)
      const lines: string[] = []
      for (const [label, keys] of fields) {
        const key = keys.find((candidate) => scalar(source[candidate]))
        if (!key) continue
        consumed.add(key)
        lines.push(`${label}：${heading(scalar(source[key]))}`)
      }
      append(lines.join('\n'))
      const other = Object.fromEntries(Object.entries(source).filter(([key]) => !consumed.has(key)))
      if (Object.keys(other).length) append(jsonBlock(other))
    }
    const appendAttachments = (attachments: unknown, filesOnly: boolean) => {
      if (attachments === undefined) return
      const entries = Array.isArray(attachments) ? attachments : [attachments]
      if (!entries.length) return
      countRows(entries.length)
      append(filesOnly ? '### 文件引用\n仅保留导出中的文件信息；引用本身不包含文件二进制内容。' : '### 附件')
      for (const attachment of entries) {
        const fields = record(attachment)
        if (!filesOnly && fields && typeof fields.extracted_content === 'string') {
          append(fields.extracted_content)
          const other = Object.fromEntries(Object.entries(fields).filter(([key]) => key !== 'extracted_content'))
          if (Object.keys(other).length) append(jsonBlock(other))
        } else append(jsonBlock(attachment))
      }
    }

    append(`# ${heading(title)}`)
    metadata(conversation, [
      ['会话 ID', ['uuid', 'id']],
      ['创建时间', ['created_at', 'create_time', 'createdAt']],
      ['更新时间', ['updated_at', 'update_time', 'updatedAt']],
    ], [messagesKey])
    if (!messages.length) append('此会话没有消息。')
    for (let index = 0; index < messages.length; index += 1) {
      const message = record(messages[index])
      append(`## 消息 ${index + 1} · ${heading(message ? messageRole(message) || '未知角色' : '未知消息')}`)
      if (!message) {
        append(jsonBlock(messages[index]))
        continue
      }
      metadata(message, [
        ['消息 ID', ['uuid', 'id']],
        ['父消息 ID', ['parent_message_uuid', 'parent_id', 'parentId']],
        ['时间', ['created_at', 'create_time', 'createdAt', 'timestamp']],
      ], ['text', 'content', 'attachments', 'files'])

      const content = message.content
      const blocks = Array.isArray(content) ? content : content === undefined ? [] : [content]
      // 先限制整个集合，再进行正文拼接，避免大量空块绕过字符预算造成无效遍历。
      countRows(blocks.length)
      const contentText = blocks.map((block) => {
        if (typeof block === 'string') return block
        const fields = record(block)
        return fields?.type === 'text' && typeof fields.text === 'string' ? fields.text : ''
      }).join('')
      // 兼容字段可能含结构化正文未提供的片段；不同则两份均保留，相同只输出一次。
      if (typeof message.text === 'string') {
        if (!blocks.length || message.text !== contentText) {
          if (blocks.length) append('### 兼容正文')
          append(message.text)
        }
      } else if (message.text !== undefined) append(jsonBlock({ text: message.text }))
      if (blocks.length) append('### 消息内容')
      for (const block of blocks) {
        if (typeof block === 'string') {
          append(block)
          continue
        }
        const fields = record(block)
        if (fields?.type === 'text' && typeof fields.text === 'string') {
          append(fields.text)
          const other = Object.fromEntries(Object.entries(fields).filter(([key]) => key !== 'type' && key !== 'text'))
          if (Object.keys(other).length) append(jsonBlock(other))
        } else if (fields?.type === 'tool_use' && record(fields.input)) {
          const input = record(fields.input)!
          if (typeof input.content === 'string' && ('title' in input || 'type' in input)) {
            // 工件源码保留真实换行供阅读，已显示的正文不再放入 JSON 重复转义。
            append('### 工件正文（仅作文本保存）')
            append(fencedBlock(input.content, 'text'))
            const otherInput = Object.fromEntries(Object.entries(input).filter(([key]) => key !== 'content'))
            append(jsonBlock({ ...fields, input: otherInput }))
          } else append(jsonBlock(block))
        } else {
          // 工件、工具结果、thinking 和未知块完整留档，不执行，也不访问其中的 URL。
          append(jsonBlock(block))
        }
      }
      appendAttachments(message.attachments, false)
      appendAttachments(message.files, true)
    }
    if (!Array.isArray(parsed) && Array.isArray(root?.conversations) && sections.length === 0) {
      const wrapper = Object.fromEntries(Object.entries(root).filter(([key]) => key !== 'conversations'))
      if (Object.keys(wrapper).length) {
        append('## 导出信息')
        append(jsonBlock(wrapper))
      }
    }
    sections.push({ title, content: parts.join('\n\n') })
  }
  return sections
}