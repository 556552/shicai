import type { MaterialHierarchyCategoryNode, MaterialHierarchySource } from '../../shared/materialHierarchy.mjs'
import type { RandomSelectionDiagnostics, RandomSelectionMeta } from '../randomEngine'
import type { MaterialGroup } from './appSupport'

export type MaterialHierarchyLibraryRequest = { id: number; version: number }

export type MaterialNodeContentMode = 'direct' | 'modules' | 'mixed' | 'all'

export type { MaterialHierarchyCategoryNode } from '../../shared/materialHierarchy.mjs'
export type MaterialHierarchyNode = MaterialGroup | MaterialHierarchyCategoryNode
export type MaterialNodeSource = MaterialHierarchySource

export type MaterialGroupCreationOptions = {
  contentMode?: 'direct' | 'modules' | 'mixed'
  parentGroupId?: number | null
  /** 仅控制前端创建后导航，不发送给数据库命令。 */
  openAfterCreate?: boolean
  /** 导航使用服务端创建回执，不通过可能跨父同名的名称查找。 */
  onCreated?: (group: MaterialGroup) => void
}

export type MaterialNodeDrawRequest = {
  source: MaterialNodeSource
  target: 'category' | 'library' | 'module'
  /** 未指定表示全部候选；空数组表示用户明确没有选择，不能退回全量。 */
  candidateIds?: number[]
  count: number
  seed?: string
  allowRepeat?: boolean
}

export type MaterialNodeDrawResult = {
  nodes: MaterialHierarchyNode[]
  meta: RandomSelectionMeta & { target: 'category' | 'library' | 'module'; sourceSignature?: string }
  diagnostics?: RandomSelectionDiagnostics
}

/** 路径使用稳定实体 ID；查看素材与复用生成规则共用，不复制素材内容。 */
export type { GenerationSelectionPath as MaterialHierarchyTrace } from './generationSelectionPath'