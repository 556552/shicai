import { useCallback } from 'react'
import type { AppData, ConfirmAction } from './appSupport'
import type { useTagBackend } from './backendHooks'
import type { ConfigTemplate } from './configTemplateTypes'
import type { AutoTagRuleDraft, TagCenterQuery } from './tagCenterTypes'

type UseTagCenterActionsOptions = {
  applyData: (data: AppData | null | undefined) => unknown
  backend: Pick<ReturnType<typeof useTagBackend>,
    | 'applyAutoTagRules'
    | 'cleanupUnusedTags'
    | 'deleteAutoTagRule'
    | 'deleteTag'
    | 'listAutoTagRules'
    | 'loadTagCenter'
    | 'loadTagSuggestions'
    | 'mergeTags'
    | 'renameTag'
    | 'saveAutoTagRule'
    | 'updateTagMeta'>
  removeConfigTemplate: (template: ConfigTemplate) => Promise<boolean>
  requestConfirm: (action: ConfirmAction) => Promise<boolean>
  runAction: (action: () => Promise<void>) => Promise<boolean>
  selectedGroupId: number | null
  setNotice: (message: string) => void
}

/** 中文注释：标签中心只暴露面板所需动作，统一处理数据回写和提示。 */
export function useTagCenterActions({
  applyData,
  backend,
  removeConfigTemplate,
  requestConfirm,
  runAction,
  selectedGroupId,
  setNotice,
}: UseTagCenterActionsOptions) {
  const loadTagCenter = useCallback((query: TagCenterQuery) => backend.loadTagCenter(query), [backend])
  const loadTagSuggestions = useCallback((searchTerm: string) => backend.loadTagSuggestions(searchTerm, 40), [backend])
  const listAutoTagRules = useCallback(() => backend.listAutoTagRules(), [backend])

  const renameTag = useCallback((name: string, newName: string) =>
    runAction(async () => {
      const result = await backend.renameTag(name, newName, selectedGroupId)
      applyData(result.data)
      setNotice(result.message)
    }), [applyData, backend, runAction, selectedGroupId, setNotice])

  const mergeTags = useCallback((sourceName: string, targetName: string) =>
    runAction(async () => {
      const result = await backend.mergeTags(sourceName, targetName, selectedGroupId)
      applyData(result.data)
      setNotice(result.message)
    }), [applyData, backend, runAction, selectedGroupId, setNotice])

  const deleteTag = useCallback((name: string) =>
    runAction(async () => {
      const result = await backend.deleteTag(name, selectedGroupId)
      applyData(result.data)
      setNotice(result.message)
    }), [applyData, backend, runAction, selectedGroupId, setNotice])

  const updateTagMeta = useCallback((name: string, color: string | null, groupName: string | null) =>
    runAction(async () => {
      const result = await backend.updateTagMeta(name, color, groupName, selectedGroupId)
      applyData(result.data)
      setNotice(result.message)
    }), [applyData, backend, runAction, selectedGroupId, setNotice])

  const cleanupUnusedTags = useCallback(() =>
    runAction(async () => {
      const result = await backend.cleanupUnusedTags(selectedGroupId)
      applyData(result.data)
      setNotice(result.message)
    }), [applyData, backend, runAction, selectedGroupId, setNotice])

  const saveAutoTagRule = useCallback((rule: AutoTagRuleDraft) =>
    runAction(async () => {
      const result = await backend.saveAutoTagRule(rule, selectedGroupId)
      applyData(result.data)
      setNotice(result.message)
    }), [applyData, backend, runAction, selectedGroupId, setNotice])

  const deleteAutoTagRule = useCallback((id: number) =>
    runAction(async () => {
      const result = await backend.deleteAutoTagRule(id, selectedGroupId)
      applyData(result.data)
      setNotice(result.message)
    }), [applyData, backend, runAction, selectedGroupId, setNotice])

  const requestDeleteAutoTagRule = useCallback((id: number) => requestConfirm({
    eyebrow: '删除自动标签规则',
    title: `规则 #${id}`,
    description: '确认删除这条自动标签规则？已写入素材的标签不会自动撤回。',
    confirmText: '确认删除',
    danger: true,
    onConfirm: () => deleteAutoTagRule(id),
  }), [deleteAutoTagRule, requestConfirm])

  const requestDeleteConfigTemplate = useCallback((template: ConfigTemplate) => requestConfirm({
    eyebrow: '删除配置模板',
    title: template.name,
    description: '确认删除这个配置模板？删除后不会影响已经应用到素材库或导入流程的配置。',
    confirmText: '确认删除',
    danger: true,
    onConfirm: () => removeConfigTemplate(template),
  }), [removeConfigTemplate, requestConfirm])

  const applyAutoTagRules = useCallback(() =>
    runAction(async () => {
      const result = await backend.applyAutoTagRules(selectedGroupId)
      applyData(result.data)
      setNotice(result.message)
    }), [applyData, backend, runAction, selectedGroupId, setNotice])

  return {
    applyAutoTagRules,
    cleanupUnusedTags,
    deleteAutoTagRule,
    deleteTag,
    listAutoTagRules,
    loadTagCenter,
    loadTagSuggestions,
    mergeTags,
    renameTag,
    requestDeleteAutoTagRule,
    requestDeleteConfigTemplate,
    saveAutoTagRule,
    updateTagMeta,
  }
}
