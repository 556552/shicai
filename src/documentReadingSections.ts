import { readingDocumentBlocks, type DocumentSourceType, type DocumentTextBlock } from './documentImport'

export type DocumentReadingSections = {
  fileName: string
  content: string
  sections: ReadonlyArray<{ title: string; content: string }>
}

export type DocumentReadingBlock = DocumentTextBlock & { sourceTitle?: string }

export function readingDocumentSectionBlocks(
  content: string,
  fileName: string,
  sourceType: DocumentSourceType,
  source: DocumentReadingSections | null,
): DocumentReadingBlock[] | null {
  // 正文或来源变化后丢弃旧分段；不能用旧会话覆盖用户修改后的内容。
  if (!source?.sections.length || source.fileName !== fileName || source.content !== content) return null
  const blocks: DocumentReadingBlock[] = []
  for (const section of source.sections) {
    // 会话边界由结构保留，正文中的分隔线和代码围栏不参与拆分；超长会话沿用阅读分卷。
    for (const block of readingDocumentBlocks(section.content, fileName, sourceType, section.title)) {
      const order = blocks.length
      blocks.push({ ...block, id: `doc-block-${order + 1}`, order, sourceTitle: section.title || block.title })
    }
  }
  return blocks
}