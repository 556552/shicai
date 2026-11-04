import type { RandomSelectionDiagnostics, RandomSelectionMeta } from '../randomEngine'
import type { MaterialGroup } from './appSupport'

export type MaterialHierarchyLibraryRequest = { id: number; version: number }

export type MaterialNodeContentMode = 'direct' | 'modules' | 'all'

export type MaterialGroupCreationOptions = {
  contentMode?: 'direct' | 'modules'
  parentGroupId?: number | null
  /** 仅控制前端创建后导航，不发送给数据库命令。 */
  openAfterCreate?: boolean
}

export type MaterialNodeDrawRequest = {
  source: { kind: 'category'; categoryId: number | null; includeDescendants?: boolean; contentMode?: MaterialNodeContentMode }
    | { kind: 'library'; groupId: number }
  target: 'library' | 'module'
  /** 未指定表示全部候选；空数组表示用户明确没有选择，不能退回全量。 */
  candidateIds?: number[]
  count: number
  seed?: string
  allowRepeat?: boolean
}

export type MaterialNodeDrawResult = {
  nodes: MaterialGroup[]
  meta: RandomSelectionMeta & { target: 'library' | 'module'; sourceSignature?: string }
  diagnostics?: RandomSelectionDiagnostics
}

/** 路径使用稳定实体 ID；查看素材与复用生成规则共用，不复制素材内容。 */
export type MaterialHierarchyTrace = {
  categoryId: number | null
  libraryId: number
  moduleId?: number
  librarySeed?: string
  moduleSeed?: string
  libraryPoolHash?: string
  modulePoolHash?: string
  librarySelection?: 'random' | 'manual'
  moduleSelection?: 'random' | 'manual'
  libraryDrawnIds?: number[]
  moduleDrawnIds?: number[]
  libraryCount?: number
  moduleCount?: number
  libraryAllowRepeat?: boolean
  moduleAllowRepeat?: boolean
  libraryCandidateIds?: number[]
  moduleCandidateIds?: number[]
  libraryCategoryId?: number | null
  libraryIncludeDescendants?: boolean
  libraryContentMode?: MaterialNodeContentMode
}