import fileGlyph from '../assets/states/file-text.svg'
import calendarGlyph from '../assets/states/calendar-range.svg'
import noteGlyph from '../assets/dialogs/connection-note.svg'
import { NativeAssetIcon } from './NativeAssetIcon'

const GLYPHS = { file: { source: fileGlyph, size: 24 }, calendar: { source: calendarGlyph, size: 48 }, note: { source: noteGlyph, size: 14 } } as const

/** 使用对应尺寸的设计矢量，颜色由所在内容面语义控制。 */
export function DesignStateIcon({ name }: { name: keyof typeof GLYPHS }) {
  const glyph = GLYPHS[name]
  return <NativeAssetIcon asset={glyph.source} size={glyph.size} data-design-state-icon={name} className={`design-state-icon design-state-${name}`} />
}