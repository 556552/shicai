import { describe, expect, it } from 'vitest'
import { readImportDocument } from './documentReaders'

function chatFile(value: unknown) {
  return new File([JSON.stringify(value)], 'conversation-export.json', { type: 'application/json' })
}

describe('chat export document imports', () => {
  it('imports nested conversations instead of keeping only their names', async () => {
    const document = await readImportDocument(chatFile([{
      uuid: 'conversation-1', name: '项目讨论', created_at: '2026-01-01T00:00:00Z',
      chat_messages: [{
        uuid: 'message-1', sender: 'human', created_at: '2026-01-01T00:01:00Z',
        text: '完整正文哨兵', content: [{ type: 'text', text: '完整正文哨兵' }],
      }, {
        uuid: 'message-2', parent_message_uuid: 'message-1', sender: 'assistant',
        content: [{ type: 'text', text: '答复正文' }],
      }],
    }]))

    expect(document.readingMode).toBe(true)
    expect(document.metadata.snapshotFormat).toBe('markdown')
    expect(document.sections).toHaveLength(1)
    expect(document.sections?.[0].title).toBe('项目讨论')
    for (const value of ['conversation-1', 'message-1', 'message-2', 'human', 'assistant', '2026-01-01T00:01:00Z', '答复正文']) {
      expect(document.content).toContain(value)
    }
    expect(document.content.match(/完整正文哨兵/g)).toHaveLength(1)
  })

  it('keeps alternate text, tool artifacts, unknown blocks and attachment references', async () => {
    const document = await readImportDocument(chatFile({
      name: '工件讨论', chat_messages: [{
        sender: 'assistant', text: '兼容字段正文', content: [
          { type: 'text', text: '结构化正文' },
          { type: 'tool_use', name: 'artifacts', input: { content: '```tsx\nconst divider = "---"\n```', title: '代码工件' } },
          { type: 'tool_result', name: 'artifacts', content: { status: 'stored' } },
          { type: 'future_block', payload: { detail: '未知块哨兵', example: '```' } },
        ],
        attachments: [{ file_name: '笔记.txt', extracted_content: '附件全文哨兵' }],
        files: [{ file_uuid: 'file-1', file_name: '截图.png' }],
      }],
    }))

    for (const value of ['兼容字段正文', '结构化正文', '代码工件', 'const divider', 'tool_result', 'stored', 'future_block', '未知块哨兵', '附件全文哨兵', '截图.png', 'file-1']) {
      expect(document.content).toContain(value)
    }
    // 嵌套工件自带反引号，外层 JSON 围栏必须更长，避免把源码当成文档结构。
    expect(document.content).toContain('````json')
    expect(document.content).toContain('````text\n```tsx\nconst divider = "---"\n```\n````')
    expect(document.content.match(/const divider/g)).toHaveLength(1)
  })

  it('accepts wrapped and generic role-based conversations without splitting their body delimiters', async () => {
    const body = '开始\n---\n```text\n正文中的---\n```\n结束'
    const document = await readImportDocument(chatFile({ conversations: [
      { title: '第一段', messages: [{ role: 'user', content: body }] },
      { title: '第二段', messages: [{ author: { role: 'assistant' }, content: { parts: ['第二段全文'] } }] },
    ] }))

    expect(document.sections?.map((section) => section.title)).toEqual(['第一段', '第二段'])
    expect(document.sections?.[0].content).toContain(body)
    expect(document.sections?.[1].content).toContain('第二段全文')
    expect(document.preferredSplitMode).toBeUndefined()
  })

  it('keeps empty conversations and unknown message values visible', async () => {
    const document = await readImportDocument(chatFile([
      { name: '空会话', chat_messages: [] },
      { name: '兼容会话', chat_messages: [null, { custom: '未知消息哨兵' }] },
    ]))

    expect(document.sections).toHaveLength(2)
    expect(document.content).toContain('空会话')
    expect(document.content).toContain('未知消息哨兵')
  })

  it('leaves ordinary JSON records and non-chat messages arrays unchanged', async () => {
    const document = await readImportDocument(chatFile([
      { name: '状态记录', messages: ['成功', '失败'] },
      { title: '业务通知配置', messages: [], enabled: true },
      { title: '素材标题', text: '素材正文' },
      '直接文本',
    ]))

    expect(document.sections).toBeUndefined()
    expect(document.readingMode).toBe(false)
    expect(document.preferredSplitMode).toBe('separator')
    expect(document.content).toBe('状态记录\n---\n业务通知配置\n---\n素材标题\n\n素材正文\n---\n直接文本')
    const emptyMessages = await readImportDocument(chatFile({ title: '业务通知配置', messages: [], enabled: true }))
    expect(emptyMessages.sections).toBeUndefined()
    expect(emptyMessages.content).toBe('业务通知配置')
  })

  it('counts nested messages and blocks against the existing structured item budget', async () => {
    await expect(readImportDocument(chatFile({
      name: '多消息', chat_messages: Array.from({ length: 4 }, () => ({ sender: 'human', text: '正文' })),
    }), { maxStructuredRows: 3 })).rejects.toThrow('JSON 条目数量过多')
    await expect(readImportDocument(chatFile({
      name: '多内容块', chat_messages: [{ sender: 'assistant', content: Array.from({ length: 5 }, () => ({ type: 'text', text: '正文' })) }],
    }), { maxStructuredRows: 4 })).rejects.toThrow('JSON 条目数量过多')
  })

  it('applies output limits to nested text and attachment content', async () => {
    await expect(readImportDocument(chatFile({
      name: '长正文', chat_messages: [{ sender: 'human', content: 'x'.repeat(500) }],
    }), { maxOutputChars: 200 })).rejects.toThrow('JSON 文本内容过大')
    await expect(readImportDocument(chatFile({
      name: '长附件', chat_messages: [{ sender: 'human', attachments: [{ extracted_content: 'x'.repeat(500) }] }],
    }), { maxOutputChars: 200 })).rejects.toThrow('JSON 文本内容过大')
  })

  it('limits nested tool results and their depth before formatting them', async () => {
    const message = { sender: 'assistant', content: [{
      type: 'tool_result', content: Array.from({ length: 20 }, () => ({ type: 'text', text: 'x' })),
    }] }
    await expect(readImportDocument(chatFile({ chat_messages: [message] }), { maxStructuredRows: 10 }))
      .rejects.toThrow('JSON 条目数量过多')
    await expect(readImportDocument(chatFile({ chat_messages: [{ content: [{ type: 'tool_result', content: [] }] }] }), {
      maxStructuredRows: 10,
    })).resolves.toMatchObject({ readingMode: true })
    let nested: unknown = '嵌套内容'
    for (let depth = 0; depth < 12; depth += 1) nested = { child: nested }
    await expect(readImportDocument(chatFile({ chat_messages: [{ sender: 'assistant', content: [{ type: 'tool_result', payload: nested }] }] }), {
      maxStructuredDepth: 8,
    })).rejects.toThrow('JSON 嵌套层级过深')
    await expect(readImportDocument(chatFile({ chat_messages: [{ sender: 'assistant', content: [{ type: 'tool_result', payload: nested }] }] }), {
      maxStructuredDepth: 32,
    })).resolves.toMatchObject({ readingMode: true })
  })

  it('accounts for escaped JSON and code fences at the exact output boundary', async () => {
    const file = chatFile([{ chat_messages: [{ content: [{
      type: 'tool_result', content: { text: '"\\\t\n\u0000\ud800😀```' },
    }] }] }, { chat_messages: [] }])
    const document = await readImportDocument(file)
    await expect(readImportDocument(file, { maxOutputChars: document.content.length }))
      .resolves.toMatchObject({ content: document.content })
    await expect(readImportDocument(file, { maxOutputChars: document.content.length - 1 }))
      .rejects.toThrow('JSON 文本内容过大')
  })
})