import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { toggleGenerationNodeSelection, type GenerationNodeSelection } from './modules/generationNodeSelection'
import { restoreGenerationSourceScope } from './modules/generationSource'
import { GenerationNodeSourceBrowser } from './modules/GenerationNodeSourceBrowser'
import type { MaterialGroup } from './modules/appSupport'

// 接口边界用实际实现验证；完整规则、迁移、游标稳定性继续由对应业务回归负责。
const metadataModule = '../shared/commandMetadata.mjs'
const { READ_COMMAND_NAMES, RETRYABLE_COMMAND_NAMES } = await import(/* @vite-ignore */ metadataModule) as { READ_COMMAND_NAMES: string[]; RETRYABLE_COMMAND_NAMES: string[] }
const recycleModule = '../server/runtime/recycle-bin.mjs'
const archiveModule = '../server/runtime/material-archive-query.mjs'
type QueryProbe = { query: (sql: string, params: unknown[]) => Promise<unknown[][]> }
type PageLoader = (conn: QueryProbe, query: { limit: number; paged?: boolean }) => Promise<unknown>
const { loadRecycleBin } = await import(/* @vite-ignore */ recycleModule) as { loadRecycleBin: PageLoader }
const { loadArchivedMaterialGroups } = await import(/* @vite-ignore */ archiveModule) as { loadArchivedMaterialGroups: PageLoader }
const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

describe('material and generation capability retention', () => {
  it('retains more than five same-level selections and rejects a partly missing saved scope', () => {
    let selected: GenerationNodeSelection = { kind: 'selection', target: 'library', groupIds: [] }
    for (let id = 1; id <= 6; id++) selected = toggleGenerationNodeSelection(selected, 'library', id)
    expect(selected).toEqual({ kind: 'selection', target: 'library', groupIds: [1, 2, 3, 4, 5, 6] })
    expect(restoreGenerationSourceScope({ kind: 'custom', groupIds: [1, 99] }, [{ id: 1 }])).toBeNull()
  })

  it('bounds initial candidate cards while retaining an off-page selected library', () => {
    const groups = Array.from({ length: 500 }, (_, index) => ({ id: index + 1, name: `Library ${index + 1}`, itemCount: 1, enabledCount: 1 })) as MaterialGroup[]
    const markup = renderToStaticMarkup(createElement(GenerationNodeSourceBrowser, {
      groups, categories: [], pinnedCategoryIds: new Set<number>(), pinnedGroupIds: new Set<number>(),
      source: { kind: 'selection', target: 'library', groupIds: [500] }, onChange: () => undefined, onAdvanced: () => undefined,
    }))
    const cards = [...markup.matchAll(/data-generation-node-level="library"/g)]
    expect(cards.length).toBeGreaterThan(1)
    // 两批80条加一个首批之外的当前库；不能以提速为由丢选项，也不能一次铺满目录。
    expect(cards.length).toBeLessThanOrEqual(161)
    expect(markup).toMatch(/aria-checked="true"[^>]*[\s\S]*?Library 500/)
  })

  it('keeps recycle reads to one bounded query even when the caller requests an oversized page', async () => {
    const query = vi.fn<QueryProbe['query']>().mockResolvedValue([[]])
    await loadRecycleBin({ query }, { paged: true, limit: 100_000 })
    expect(query).toHaveBeenCalledTimes(1)
    const limits = [...query.mock.calls[0][0].matchAll(/\bLIMIT\s+(\d+)/gi)].map((match) => Number(match[1]))
    expect(limits).toHaveLength((query.mock.calls[0][0].match(/UNION ALL/g) ?? []).length + 2)
    expect(Math.max(...limits)).toBeLessThanOrEqual(201)
  })

  it('keeps archive reads to one bounded query even when the caller requests an oversized page', async () => {
    const query = vi.fn<QueryProbe['query']>().mockResolvedValue([[]])
    await loadArchivedMaterialGroups({ query }, { limit: 100_000 })
    expect(query).toHaveBeenCalledTimes(1)
    const [sql, params] = query.mock.calls[0]
    expect(sql).toMatch(/\bLIMIT\s+\?/i)
    expect(Number(params.at(-1))).toBeLessThanOrEqual(101)
  })

  it('retains archive access as a retryable read and loads its interface and styles on demand', () => {
    for (const command of ['load_archived_material_groups', 'load_recycle_bin']) {
      expect(READ_COMMAND_NAMES).toContain(command)
      expect(RETRYABLE_COMMAND_NAMES).toContain(command)
    }
    const workspace = source('./modules/materialLibraryWorkspace.tsx')
    // 通用延迟弹窗接管等待/失败反馈，仍只在打开归档时发起动态加载。
    expect(workspace).toContain("import('./MaterialArchiveDialog')")
    expect(workspace).toContain("import('./MaterialArchiveDialog?retry')")
    expect(workspace).not.toMatch(/import\s+(?:type\s+)?[\w*{},\s]+\s+from\s+['"]\.\/MaterialArchiveDialog(?:\?retry)?['"]/)
    expect(workspace).toMatch(/archiveOpen\s*&&\s*onRestoreArchivedGroup\s*\?\s*<DeferredDialog\s+load=\{loadMaterialArchiveDialog\}/)
    const deferredDialog = source('./modules/deferredDialogLoading.tsx')
    expect(deferredDialog).toContain('fallback={<DeferredDialogLoading label={label} onClose={onClose} leaveWorkspaceChrome={leaveWorkspaceChrome} />}')
    expect(deferredDialog).toContain('errorFallback={(retry) =>')
    expect(deferredDialog).toContain('onClick={retry}')
    expect(deferredDialog).toContain('onClick={onClose}>取消')
    expect(source('./styles/apple-system.css')).not.toContain('apple-material-archive.css')
    expect(source('./modules/MaterialArchiveDialog.tsx')).toMatch(/import\s+['"][^'"]*apple-material-archive\.css['"]\s*;?/)
  })

  it('keeps graph workbench loading recoverable from both library and material detail', () => {
    for (const path of ['./modules/materialLibraryWorkspace.tsx', './modules/materialDetailDialog.tsx']) {
      const entry = source(path)
      expect(entry).toContain("import('./materialGraphWorkbench')")
      expect(entry).toContain("import('./materialGraphWorkbench?retry')")
      expect(entry).not.toMatch(/import\s+(?:type\s+)?[\w*{},\s]+\s+from\s+['"]\.\/materialGraphWorkbench(?:\?retry)?['"]/)
      expect(entry).toMatch(/graphWorkbenchOpen\s*\?\s*\(\s*<DeferredDialog\s+load=\{loadMaterialGraphWorkbench\}/)
    }
    const detail = source('./modules/materialDetailDialog.tsx')
    expect(detail).toContain('initialRootId: viewer.item.id')
    expect(detail).toContain('onOpenRelatedMaterial({ ...viewer.item, id: node.id')
  })

  it('retains cancellation, stale-response protection and bounded page replacement for recycle search', () => {
    // 暂无DOM hook运行器，竞态行为由governance-paths浏览器回归验证；这里防止防护被直接删掉。
    const hook = source('./modules/useRecycleBinPage.ts')
    expect(hook).toMatch(/new\s+AbortController\(/)
    expect(hook).toMatch(/\.abort\(\)/)
    expect(hook).toMatch(/if\s*\(\s*!\w+\.signal\.aborted\s*\)/)
    expect(hook).toMatch(/setState\(\{[^}]*page:\s*result\b/)
    expect(hook).not.toMatch(/page:\s*\{[^}]*items:\s*\[\s*\.\.\./)
  })
})