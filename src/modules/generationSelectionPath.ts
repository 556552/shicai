import type { MaterialGenerationStep } from '../../shared/materialGenerationPath.mjs'

export type GenerationSelectionPath = {
  version?: 2
  steps?: MaterialGenerationStep[]
  categoryId: number | null
  libraryId: number
  libraryCategoryId?: number | null
  libraryIncludeDescendants?: boolean
  libraryContentMode?: 'direct' | 'modules' | 'mixed' | 'all'
  moduleId?: number
  librarySeed?: string
  moduleSeed?: string
  libraryPoolHash?: string
  modulePoolHash?: string
  librarySelection?: 'random' | 'manual'
  moduleSelection?: 'random' | 'manual'
  libraryCandidateIds?: number[]
  moduleCandidateIds?: number[]
  libraryDrawnIds?: number[]
  moduleDrawnIds?: number[]
  libraryCount?: number
  moduleCount?: number
  libraryAllowRepeat?: boolean
  moduleAllowRepeat?: boolean
  libraryMode?: 'random' | 'manual'
  moduleMode?: 'random' | 'manual'
}

/** 保留同一父库的抽取证据；模块阶段整体替换，手选时不会继承旧随机种子和候选。 */
export function mergeGenerationSelectionPath(
  libraryPath: GenerationSelectionPath | null | undefined,
  modulePath: GenerationSelectionPath,
): GenerationSelectionPath {
  const previous = libraryPath?.libraryId === modulePath.libraryId ? libraryPath : null
  const libraryFields = Object.fromEntries(Object.entries(previous ?? {}).filter(([key]) => !key.startsWith('module')))
  const moduleFields = Object.fromEntries(Object.entries(modulePath).filter(([key]) => key.startsWith('module')))
  return { ...modulePath, ...libraryFields, ...moduleFields }
}