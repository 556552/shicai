import type { ImportExistingEntry } from './importPreview'

export type ImportPreviewFixture = {
  name: string
  values: string[]
  existing: ImportExistingEntry[]
  expectedStatuses: string[]
  expectedAccepted: Record<'skip' | 'keep' | 'merge' | 'replace', number>
}

export const IMPORT_PREVIEW_FIXTURES: ImportPreviewFixture[] = [
  {
    name: 'mixed new existing duplicate rows',
    values: ['甲 #新标签', '乙', '乙 #重复'],
    existing: [{ id: 7, value: '甲' }],
    expectedStatuses: ['existing', 'new', 'duplicate'],
    expectedAccepted: { skip: 1, keep: 3, merge: 2, replace: 2 },
  },
  {
    name: 'tab metadata keeps import options',
    values: ['甲\t#新\tweight=2.5\tenabled=false', '丙\tweight=0'],
    existing: [{ id: 7, value: '甲' }],
    expectedStatuses: ['existing', 'new'],
    expectedAccepted: { skip: 1, keep: 2, merge: 2, replace: 2 },
  },
  {
    name: 'recovery retry preserves normalized identity',
    values: ['恢复项 #失败', '恢复项 #失败', '新恢复项'],
    existing: [{ id: 11, value: '恢复项' }],
    expectedStatuses: ['existing', 'existing', 'new'],
    expectedAccepted: { skip: 1, keep: 3, merge: 3, replace: 3 },
  },
]
