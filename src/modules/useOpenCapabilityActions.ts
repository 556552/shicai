import { useCallback, type Dispatch, type SetStateAction } from 'react'
import {
  downloadTextFileFromBrowser,
  pickTextFileFromBrowser,
  saveAccessToken,
} from '../backend'
import {
  copyTextWithTemporaryTextarea,
  type AppData,
  type LastSave,
} from './appSupport'
import { resolveInsertedMaterialSave } from './materialSaveResult'
import type {
  useConfigTemplateBackend,
  useFileBackend,
  useMaterialBackend,
  useOpenCapabilitiesBackend,
  useTagBackend,
} from './backendHooks'
import type { ConfigTemplate } from './configTemplateTypes'
import { LIBRARY_NOT_READY_NOTICE } from './readinessCopy'
import {
  exportAnkiTsv,
  exportNotionCsv,
  exportObsidianMarkdown,
  exportTemplatesRulesJson,
  materialEntriesFromMarkdown,
  openCapabilityFileName,
  parseTemplatesRulesJson,
} from './openCapabilities'
import type {
  OpenCapabilitySettings,
  OpenExportFormat,
  OpenImportKind,
} from './openCapabilitiesTypes'
import type { AutoTagRuleDraft } from './tagCenterTypes'

type UseOpenCapabilityActionsOptions = {
  applyData: (data: AppData | null | undefined) => unknown
  browserMode: boolean
  configTemplateBackend: Pick<ReturnType<typeof useConfigTemplateBackend>, 'saveConfigTemplate'>
  data: AppData | null
  fileBackend: Pick<ReturnType<typeof useFileBackend>, 'exportTextFile' | 'importTextFile'>
  materialBackend: Pick<ReturnType<typeof useMaterialBackend>, 'addComplexItems'>
  openCapabilitiesBackend: Pick<ReturnType<typeof useOpenCapabilitiesBackend>,
    'issueApiToken' | 'saveOpenCapabilities' | 'testOpenWebhook'>
  openCapabilitySettings: OpenCapabilitySettings
  runAction: (action: () => Promise<void>) => Promise<boolean>
  selectedGroupId: number | null
  setLastSave?: Dispatch<SetStateAction<LastSave | null>>
  setNotice: (message: string) => void
  setters: {
    setOpenApiToken: Dispatch<SetStateAction<string>>
    setOpenBookmarkToken: Dispatch<SetStateAction<string>>
    setOpenCapabilitySettings: Dispatch<SetStateAction<OpenCapabilitySettings>>
  }
  tagBackend: Pick<ReturnType<typeof useTagBackend>, 'listAutoTagRules' | 'saveAutoTagRule'>
  templateCenter: {
    refresh: () => Promise<unknown>
    templates: ConfigTemplate[]
  }
}

/** 中文注释：开放能力的 token、Webhook 与导入导出共用一个边界，保持浏览器/原生分支一致。 */
export function useOpenCapabilityActions({
  applyData,
  browserMode,
  configTemplateBackend,
  data,
  fileBackend,
  materialBackend,
  openCapabilitiesBackend,
  openCapabilitySettings,
  runAction,
  selectedGroupId,
  setLastSave,
  setNotice,
  setters,
  tagBackend,
  templateCenter,
}: UseOpenCapabilityActionsOptions) {
  const { setOpenApiToken, setOpenBookmarkToken, setOpenCapabilitySettings } = setters

  const copyOpenCapabilityText = useCallback((value: string) => {
    if (!value || value === '<API_TOKEN>' || value === '<BOOKMARK_TOKEN>') {
      setNotice('请先签发 API token')
      return
    }
    setNotice(copyTextWithTemporaryTextarea(value) ? '已复制到剪贴板' : '剪贴板拒绝了复制请求')
  }, [setNotice])

  const issueOpenApiToken = useCallback(async () => {
    if (!browserMode) {
      setNotice('HTTP API token 仅浏览器服务模式可用')
      return
    }
    await runAction(async () => {
      const result = await openCapabilitiesBackend.issueApiToken()
      saveAccessToken(result.token)
      setOpenApiToken(result.token)
      setOpenBookmarkToken(result.bookmarkToken ?? '')
      setNotice(result.message)
    })
  }, [browserMode, openCapabilitiesBackend, runAction, setNotice, setOpenApiToken, setOpenBookmarkToken])

  const saveOpenCapabilitySettings = useCallback(async () => {
    if (!browserMode) {
      setNotice('Webhook 设置仅浏览器服务模式可用')
      return
    }
    await runAction(async () => {
      const result = await openCapabilitiesBackend.saveOpenCapabilities(openCapabilitySettings)
      setOpenCapabilitySettings(result.settings)
      setNotice(result.message)
    })
  }, [browserMode, openCapabilitiesBackend, openCapabilitySettings, runAction, setNotice, setOpenCapabilitySettings])

  const testOpenWebhook = useCallback(async () => {
    if (!browserMode) {
      setNotice('Webhook 测试仅浏览器服务模式可用')
      return
    }
    await runAction(async () => {
      const result = await openCapabilitiesBackend.testOpenWebhook(openCapabilitySettings)
      setNotice(result.message)
    })
  }, [browserMode, openCapabilitiesBackend, openCapabilitySettings, runAction, setNotice])

  const exportOpenCapability = useCallback(async (format: OpenExportFormat) => {
    if (!data) {
      setNotice(LIBRARY_NOT_READY_NOTICE)
      return
    }
    await runAction(async () => {
      const content = format === 'obsidian'
        ? exportObsidianMarkdown(data)
        : format === 'notion'
          ? exportNotionCsv(data)
          : format === 'anki'
            ? exportAnkiTsv(data)
            : exportTemplatesRulesJson(templateCenter.templates, await tagBackend.listAutoTagRules())
      const fileName = openCapabilityFileName(format)
      if (browserMode) {
        const exportedName = downloadTextFileFromBrowser(fileName, content)
        setNotice(`已导出 ${exportedName}`)
        return
      }
      const exportedPath = await fileBackend.exportTextFile(fileName, content)
      if (exportedPath) setNotice(`已导出到 ${exportedPath}`)
    })
  }, [browserMode, data, fileBackend, runAction, setNotice, tagBackend, templateCenter.templates])

  const readOpenCapabilityImportFile = useCallback((kind: OpenImportKind) => {
    if (browserMode) {
      return pickTextFileFromBrowser(
        kind === 'markdown_frontmatter'
          ? '.md,.markdown,.txt,text/markdown,text/plain'
          : '.json,application/json,text/plain',
      )
    }
    return fileBackend.importTextFile()
  }, [browserMode, fileBackend])

  const importOpenCapability = useCallback(async (kind: OpenImportKind) => {
    await runAction(async () => {
      const imported = await readOpenCapabilityImportFile(kind)
      if (!imported) return
      if (kind === 'markdown_frontmatter') {
        if (selectedGroupId === null) throw new Error('请先选择要导入的素材库')
        const entries = materialEntriesFromMarkdown(imported.content, imported.fileName)
        if (!entries.length) throw new Error('Markdown 文件中没有可导入内容')
        const result = await materialBackend.addComplexItems(selectedGroupId, entries, true)
        const lastSave = resolveInsertedMaterialSave(selectedGroupId, entries.map((entry) => entry.text), result)
        if (lastSave) setLastSave?.(lastSave)
        applyData(result.data)
        setNotice(`已导入 ${entries.length} 条 Markdown 素材`)
        return
      }

      const bundle = parseTemplatesRulesJson(imported.content)
      for (const template of bundle.templates) {
        await configTemplateBackend.saveConfigTemplate(
          template.templateType,
          template.name,
          template.description,
          template.config,
          template.sourceGroupId,
        )
      }
      let latestData: AppData | null = null
      for (const rule of bundle.autoTagRules) {
        const draft: AutoTagRuleDraft = {
          name: rule.name,
          sourceType: rule.sourceType,
          matchMode: rule.matchMode,
          pattern: rule.pattern,
          targetTags: rule.targetTags,
          enabled: rule.enabled,
          priority: rule.priority,
        }
        const result = await tagBackend.saveAutoTagRule(draft, selectedGroupId)
        if (result.data) latestData = result.data
      }
      if (latestData) applyData(latestData)
      await templateCenter.refresh()
      setNotice(`已导入模板 ${bundle.templates.length} 个，自动打标签规则 ${bundle.autoTagRules.length} 条`)
    })
  }, [applyData, configTemplateBackend, materialBackend, readOpenCapabilityImportFile, runAction, selectedGroupId, setLastSave, setNotice, tagBackend, templateCenter])

  return {
    copyOpenCapabilityText,
    exportOpenCapability,
    importOpenCapability,
    issueOpenApiToken,
    readOpenCapabilityImportFile,
    saveOpenCapabilitySettings,
    testOpenWebhook,
  }
}
