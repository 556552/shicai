import type { DisplayItem } from './displayEngine'

// 展示类型文案供卡片及错误兜底共用。
export function displayKindLabel(kind: DisplayItem['kind']) {
  return ({
    code: '代码',
    longText: '文稿',
    media: '媒体',
    missing: '缺失',
    mixed: '混合',
    plain: '文本',
    structured: '结构化',
    table: '表格',
  } satisfies Record<DisplayItem['kind'], string>)[kind]
}