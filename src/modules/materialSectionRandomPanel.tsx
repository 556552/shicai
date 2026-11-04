import { Shuffle } from 'lucide-react'
import type { ComponentProps } from 'react'
import { DesignStateIcon } from '../ui/DesignStateIcon'
import { useMemo, useRef, useState } from 'react'
import { readableMarkdownPreview, readableMarkdownTitle, visibleMarkdownCopyText } from '../markdownUtils'
import type { RandomCandidate, RandomSelectionMeta, RandomSelectionResult, RandomSelectionRule } from '../randomEngine'
import { LoadMoreButton, TextResultPreview } from '../resultView'
import {
  BufferedSearchField,
  NativeButton,
  NativeCheckbox,
  NativeEmptyState,
  NativeMenu,
  NativeTextArea,
  NativeTextField,
} from '../ui/native'
import {
  MAX_GENERATION_COUNT,
  MEDIA_RESULT_PAGE_SIZE,
  type MaterialItem,
  smartSeparatorConfidenceLabel,
  smartSeparatorModeLabel,
} from './appSupport'
import {
  analyzeMaterialSections,
  generateMaterialSectionSelection,
  materialSectionExport,
  materialSectionRandomCandidates,
  parseMaterialSectionHeadingRules,
  type MaterialSection,
  type MaterialSectionExport,
} from './materialSectionRandom'
import {
  materialSectionContentSignature,
  materialSectionSplitSignature,
  readMaterialSectionRandomRestore,
  writeMaterialSectionRandomRestore,
  normalizeMaterialSectionRandomPreferences,
  readMaterialSectionRandomPreferences,
  writeMaterialSectionRandomPreferences,
  type MaterialSectionRandomPreferences,
} from './materialSectionRandomPreferences'

type TextResultPreviewProps = ComponentProps<typeof TextResultPreview>

export type MaterialSectionServerRandomRequest = {
  candidates: RandomCandidate<MaterialSection>[]
  rule: RandomSelectionRule
}

export type MaterialSectionServerRandomResult = Pick<
  RandomSelectionResult<unknown>,
  'itemIds' | 'meta' | 'diagnostics'
>

export type MaterialSectionHistorySaveRequest = {
  item: MaterialItem
  results: MaterialSection[]
  countRequested: number
  preferences: MaterialSectionRandomPreferences
  seed: string
  meta: RandomSelectionMeta
  includedSectionIds: string[]
  contentSignature: string
  splitSignature: string
}

export type MaterialSectionRandomPanelProps = {
  item: MaterialItem
  displayConfig: TextResultPreviewProps['displayConfig']
  showDiagnostics: boolean
  onCopyDisplay: TextResultPreviewProps['onCopyDisplay']
  onCopyText: (text: string) => void | Promise<void>
  onExportFile: (file: MaterialSectionExport) => void | Promise<void>
  onGenerateServer?: (request: MaterialSectionServerRandomRequest) => Promise<MaterialSectionServerRandomResult>
  onSaveHistory?: (request: MaterialSectionHistorySaveRequest) => Promise<number>
}

export const MATERIAL_SECTION_SERVER_GENERATION_THRESHOLD = 200
const MATERIAL_SECTION_PREVIEW_LIMIT = 80
const MATERIAL_SECTION_SERVER_CANDIDATE_LIMIT = 5_000

export function MaterialSectionRandomPanel({
  item,
  displayConfig,
  showDiagnostics,
  onCopyDisplay,
  onCopyText,
  onExportFile,
  onGenerateServer,
  onSaveHistory,
}: MaterialSectionRandomPanelProps) {
  const [preferences, setPreferences] = useState(readMaterialSectionRandomPreferences)
  const [restoredSelection, setRestoredSelection] = useState(() => readMaterialSectionRandomRestore(item.id))
  const [seed, setSeed] = useState(restoredSelection?.seed ?? '')
  const [candidateSearch, setCandidateSearch] = useState('')
  const [candidatePage, setCandidatePage] = useState({ key: '', count: MATERIAL_SECTION_PREVIEW_LIMIT })
  // 切分配置变化后自动回到全选，避免旧段落 ID 污染新候选。
  const [includedState, setIncludedState] = useState<{ signature: string; ids: Set<string> }>({
    signature: '',
    ids: new Set(),
  })
  const [results, setResults] = useState<MaterialSection[]>([])
  const [resultMeta, setResultMeta] = useState<RandomSelectionMeta | null>(null)
  const [resultSummary, setResultSummary] = useState('')
  const [resultStatus, setResultStatus] = useState('')
  const [resultStatusError, setResultStatusError] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [generating, setGenerating] = useState(false)
  const generatingRef = useRef(false)
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set())
  const [visibleResultCount, setVisibleResultCount] = useState(MEDIA_RESULT_PAGE_SIZE)
  const [fullResultsOpen, setFullResultsOpen] = useState(false)
  const {
    splitMode,
    smartMode,
    separator,
    generationCount,
    allowRepeat,
    customHeadingRuleText,
    exportFormat,
  } = preferences
  const customHeadingRules = useMemo(
    () => parseMaterialSectionHeadingRules(customHeadingRuleText),
    [customHeadingRuleText],
  )
  const hasTextContent = (item.itemType === 'text' || item.itemType === 'mixed') && Boolean(item.value.trim())
  const analysis = useMemo(
    () => analyzeMaterialSections(hasTextContent ? item.value : '', {
      mode: splitMode,
      smartMode,
      separator,
      customHeadingRules: customHeadingRules.rules,
    }),
    [customHeadingRules.rules, hasTextContent, item.value, separator, smartMode, splitMode],
  )
  const analysisSignature = useMemo(
    () => [
      item.id,
      item.contentHash ?? item.updatedAt,
      splitMode,
      smartMode,
      separator,
      customHeadingRuleText,
      analysis.sections.map((section) => section.id).join(','),
    ].join(':'),
    [
      analysis.sections,
      customHeadingRuleText,
      item.contentHash,
      item.id,
      item.updatedAt,
      separator,
      smartMode,
      splitMode,
    ],
  )
  const defaultIncludedIds = useMemo(
    () => new Set(analysis.sections.map((section) => section.id)),
    [analysis.sections],
  )
  const contentSignature = useMemo(() => materialSectionContentSignature({ contentHash: item.contentHash, value: item.value }), [item.contentHash, item.value])
  const splitSignature = materialSectionSplitSignature(preferences)
  const restoredIncludedIds = useMemo(() => restoredSelection?.includedSectionIds !== undefined
    && restoredSelection.contentSignature === contentSignature && restoredSelection.splitSignature === splitSignature
    ? new Set(restoredSelection.includedSectionIds.filter((id) => defaultIncludedIds.has(id))) : null,
  [restoredSelection, contentSignature, splitSignature, defaultIncludedIds])
  const selectionRestoreInvalid = restoredSelection?.includedSectionIds !== undefined && restoredIncludedIds === null
  const includedIds = includedState.signature === analysisSignature ? includedState.ids : restoredIncludedIds ?? defaultIncludedIds
  const includedSections = analysis.sections.filter((section) => includedIds.has(section.id))
  const maximumCount = allowRepeat ? MAX_GENERATION_COUNT : includedSections.length
  const effectiveCount = Math.min(
    Math.max(1, maximumCount),
    Math.max(1, Math.floor(Number(generationCount) || 1)),
  )
  const filteredSections = useMemo(() => {
    const query = candidateSearch.trim().toLocaleLowerCase()
    return query ? analysis.sections.filter((section) => section.text.toLocaleLowerCase().includes(query)) : analysis.sections
  }, [analysis.sections, candidateSearch])
  const candidatePageKey = `${analysisSignature}:${candidateSearch}`
  const candidateCount = candidatePage.key === candidatePageKey ? candidatePage.count : MATERIAL_SECTION_PREVIEW_LIMIT
  const previewSections = filteredSections.slice(0, candidateCount)
  const resultTexts = useMemo(() => results.map((section) => section.text), [results])
  const hasResults = results.length > 0

  function updatePreferences(patch: Partial<MaterialSectionRandomPreferences>) {
    setPreferences((current) => {
      const next = normalizeMaterialSectionRandomPreferences({ ...current, ...patch })
      writeMaterialSectionRandomPreferences(next)
      return next
    })
  }

  function resetResults() {
    setResults([])
    setResultMeta(null)
    setResultSummary('')
    setResultStatus('')
    setResultStatusError(false)
    setErrorMessage('')
    setExpandedKeys(new Set())
    setVisibleResultCount(MEDIA_RESULT_PAGE_SIZE)
    setFullResultsOpen(false)
  }

  function updateSplitPreference(patch: Partial<MaterialSectionRandomPreferences>) {
    if (patch.splitMode !== undefined || patch.smartMode !== undefined || patch.separator !== undefined || patch.customHeadingRuleText !== undefined) {
      setRestoredSelection(null)
      writeMaterialSectionRandomRestore({ materialId: item.id, seed })
    }
    updatePreferences(patch)
    resetResults()
  }

  function updateIncludedIds(next: Set<string>) {
    setIncludedState({ signature: analysisSignature, ids: next })
    setRestoredSelection(null)
    writeMaterialSectionRandomRestore({ materialId: item.id, seed, includedSectionIds: [...next], contentSignature, splitSignature })
    resetResults()
  }

  function toggleSection(sectionId: string) {
    const next = new Set(includedIds)
    if (next.has(sectionId)) next.delete(sectionId)
    else next.add(sectionId)
    updateIncludedIds(next)
  }

  async function generateSections() {
    if (!includedSections.length) {
      setErrorMessage('请至少选择一个候选段落')
      return
    }
    if (generatingRef.current) return
    generatingRef.current = true
    writeMaterialSectionRandomRestore({ materialId: item.id, seed: seed.trim(), includedSectionIds: includedSections.map((section) => section.id), contentSignature, splitSignature })
    setGenerating(true)
    setErrorMessage('')
    setResultStatus('')
    setResultStatusError(false)
    try {
      let generatedSections: MaterialSection[]
      let meta: RandomSelectionMeta
      let fallbackMessage = ''
      const useServer = effectiveCount >= MATERIAL_SECTION_SERVER_GENERATION_THRESHOLD &&
        includedSections.length <= MATERIAL_SECTION_SERVER_CANDIDATE_LIMIT &&
        Boolean(onGenerateServer)

      if (useServer && onGenerateServer) {
        try {
          const serverResult = await onGenerateServer({
            candidates: materialSectionRandomCandidates(includedSections),
            rule: {
              count: effectiveCount,
              allowRepeat,
              seed: seed.trim() || undefined,
              weightMode: 'equal',
              engine: 'server',
            },
          })
          const sectionById = new Map(includedSections.map((section) => [section.id, section]))
          generatedSections = serverResult.itemIds
            .map((id) => sectionById.get(String(id)))
            .filter((section): section is MaterialSection => Boolean(section))
          if (generatedSections.length !== effectiveCount) throw new Error('服务端返回的段落数量不完整')
          meta = serverResult.meta
        } catch (error) {
          const clientResult = generateMaterialSectionSelection(includedSections, effectiveCount, allowRepeat, seed)
          generatedSections = clientResult.selections.map((selection) => selection.item)
          meta = clientResult.meta
          fallbackMessage = `服务端随机暂不可用，已自动改用本机随机：${errorText(error)}`
        }
      } else {
        const clientResult = generateMaterialSectionSelection(includedSections, effectiveCount, allowRepeat, seed)
        generatedSections = clientResult.selections.map((selection) => selection.item)
        meta = clientResult.meta
      }

      updatePreferences({ generationCount: effectiveCount })
      setResults(generatedSections)
      setVisibleResultCount(MEDIA_RESULT_PAGE_SIZE)
      setResultMeta(meta)
      setResultSummary(
        `${generatedSections.length} 条 · ${meta.engine === 'server' ? '服务端随机' : '本机随机'} · ${meta.rng === 'seeded' ? '固定种子' : '安全随机'}`,
      )
      setResultStatus(fallbackMessage || (onSaveHistory ? '正在保存到生成历史…' : ''))
      setResultStatusError(false)
      setExpandedKeys(new Set())

      if (onSaveHistory) {
        try {
          const historyId = await onSaveHistory({
            item,
            results: generatedSections,
            countRequested: effectiveCount,
            preferences: { ...preferences, generationCount: effectiveCount },
            seed: seed.trim(),
            meta,
            includedSectionIds: includedSections.map((section) => section.id),
            contentSignature,
            splitSignature,
          })
          setResultStatus(`${fallbackMessage ? `${fallbackMessage}；` : ''}已保存到生成历史 #${historyId}`)
        } catch (error) {
          setResultStatus(`${fallbackMessage ? `${fallbackMessage}；` : ''}结果已生成，但历史保存失败：${errorText(error)}`)
          setResultStatusError(true)
        }
      }
    } catch (error) {
      setErrorMessage(errorText(error) || '随机生成失败')
    } finally {
      generatingRef.current = false
      setGenerating(false)
    }
  }

  async function exportResults() {
    if (!results.length) return
    try {
      const title = item.title?.trim() || `素材 ${item.id}`
      await onExportFile(materialSectionExport(
        results,
        exportFormat,
        item.id,
        title,
        {
          ...resultMeta,
          splitMode,
          smartMode,
          customHeadingRuleCount: customHeadingRules.rules.length,
        },
      ))
      setResultStatus(`已导出 ${exportFormat.toUpperCase()} 文件`)
      setResultStatusError(false)
    } catch (error) {
      setResultStatus(`导出失败：${errorText(error)}`)
      setResultStatusError(true)
    }
  }

  function toggleExpanded(key: string) {
    setExpandedKeys((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function loadMoreResults() {
    setVisibleResultCount((current) => Math.min(results.length, current + MEDIA_RESULT_PAGE_SIZE))
  }

  if (!hasTextContent) {
    return (
      <NativeEmptyState
        className="material-section-random-empty"
        icon={<Shuffle size={20} />}
        title="当前素材没有可切分正文"
        description="正文分段随机适用于文本或带正文的图文素材，纯图片素材不会把文件名作为随机段落。"
      />
    )
  }

  return (
    <section className={`material-section-random-panel${hasResults ? ' has-results' : ''}${errorMessage && !includedSections.length ? ' is-selection-error' : ''}`} aria-label="素材正文随机生成">
      <div className="material-section-random-toolbar">
        <div>
          <strong>按正文结构随机</strong>
          <small>
            已识别 {analysis.sections.length} 段 · 已选择 {includedSections.length} 段
            {analysis.headingLabel ? ` · ${analysis.headingLabel}` : ''}
          </small>
        </div>
        <div className="button-row">
          <NativeButton
            className="native-action-button"
            type="button"
            onClick={() => updateIncludedIds(new Set(analysis.sections.map((section) => section.id)))}
            disabled={!analysis.sections.length || includedSections.length === analysis.sections.length || generating}
          >
            全选
          </NativeButton>
          <NativeButton
            className="native-action-button"
            type="button"
            onClick={() => updateIncludedIds(new Set())}
            disabled={!includedSections.length || generating}
          >
            清空
          </NativeButton>
        </div>
      </div>

      {selectionRestoreInvalid ? <p className="helper-text" role="status">来源正文或切分规则已变化，未套用历史段落选择；请重新选择候选段落。</p> : null}

      <div className="material-section-random-controls">
        <label>
          <span>切分方式</span>
          <NativeMenu
            aria-label="正文切分方式"
            value={splitMode}
            onChange={(event) => updateSplitPreference({
              splitMode: event.target.value as MaterialSectionRandomPreferences['splitMode'],
            })}
            disabled={generating}
          >
            <option value="major">大标题（推荐）</option>
            <option value="all">全部识别边界</option>
            <option value="separator">自定义分隔符</option>
          </NativeMenu>
        </label>
        {splitMode !== 'separator' ? (
          <label>
            <span>识别强度</span>
            <NativeMenu
              aria-label="标题识别强度"
              value={smartMode}
              onChange={(event) => updateSplitPreference({
                smartMode: event.target.value as MaterialSectionRandomPreferences['smartMode'],
              })}
              disabled={generating}
            >
              <option value="conservative">{smartSeparatorModeLabel('conservative')}</option>
              <option value="balanced">{smartSeparatorModeLabel('balanced')}</option>
              <option value="aggressive">{smartSeparatorModeLabel('aggressive')}</option>
            </NativeMenu>
          </label>
        ) : (
          <label>
            <span>独立行分隔符</span>
            <NativeTextField
              aria-label="自定义正文分隔符"
              value={separator}
              onChange={(event) => updateSplitPreference({ separator: event.target.value })}
              placeholder="例如 ---"
              disabled={generating}
            />
          </label>
        )}
        <label>
          <span>生成条数</span>
          <NativeTextField
            aria-label="正文随机生成条数"
            type="number"
            min={1}
            max={Math.max(1, maximumCount)}
            value={generationCount}
            onChange={(event) => {
              updatePreferences({ generationCount: Number(event.target.value) })
              setErrorMessage('')
            }}
            disabled={generating}
          />
        </label>
        <label>
          <span>固定种子（可选）</span>
          <NativeTextField
            aria-label="正文随机固定种子"
            value={seed}
            onChange={(event) => {
              setSeed(event.target.value)
              setErrorMessage('')
            }}
            placeholder="留空则每次不同"
            disabled={generating}
          />
        </label>
      </div>

      <details className="material-section-random-rule-editor" open>
        <summary>
          <span>额外标题规则</span>
          <small>{customHeadingRules.rules.length ? `已启用 ${customHeadingRules.rules.length} 条` : '可选'}</small>
        </summary>
        <div>
          <p>每行填写“层级|名称|正则表达式”，层级 1 为大标题、2-6 为下级标题；代码块中的内容不会匹配。</p>
          <label className="material-section-random-rule-field">
            <span>额外标题规则</span>
          <NativeTextArea
            aria-label="额外标题规则"
            rows={Math.min(4, Math.max(1, customHeadingRuleText.split('\n').length))}
            value={customHeadingRuleText}
            onChange={(event) => updateSplitPreference({ customHeadingRuleText: event.target.value })}
            placeholder={'1|项目标题|^项目(?:[一二三四五六七八九十]+|\\d+)[：:]'}
            disabled={generating}
          />
          </label>
          {customHeadingRules.errors.length ? (
            <div className="material-section-random-rule-errors" role="alert">
              {customHeadingRules.errors.map((error) => <span key={error}>{error}</span>)}
            </div>
          ) : null}
        </div>
      </details>

      <div className="material-section-random-actions">
        <NativeCheckbox
          checked={allowRepeat}
          label="允许重复"
          onChange={(event) => updateSplitPreference({ allowRepeat: event.target.checked })}
          disabled={generating}
        />
        <small>
          {allowRepeat
            ? `最多生成 ${MAX_GENERATION_COUNT.toLocaleString()} 条；${MATERIAL_SECTION_SERVER_GENERATION_THRESHOLD} 条起自动使用服务端`
            : `不重复模式最多生成 ${includedSections.length} 条`}
        </small>
        <NativeButton
          className="native-action-button primary"
          type="button"
          variant="primary"
          onClick={() => void generateSections()}
          disabled={generating}
        >
          <Shuffle size={17} />
          <span>{generating ? '正在生成…' : '随机生成'}</span>
        </NativeButton>
      </div>

      {item.itemType === 'mixed' && item.assetCount > 0 ? (
        <div className="material-section-random-notice">
          当前为图文素材，本功能只随机正文段落，原素材图片不会重复附加到每个结果。
        </div>
      ) : null}
      {errorMessage ? <div className="material-section-random-error" role="alert">{errorMessage}</div> : null}

      {hasResults ? (
        <section className="material-section-random-results" aria-label="正文随机结果">
          <div className="material-section-random-result-head">
            <div>
              <strong>生成结果</strong>
              <small>
                本次随机 {results.length} 段
                {resultStatus ? <span className={`material-section-random-save-status${resultStatusError ? ' error' : ''}`} role={resultStatusError ? 'alert' : 'status'}> · {resultStatus}</span> : null}
              </small>
            </div>
          </div>
          <div className="button-row material-section-random-result-actions">
            <NativeButton className="native-action-button" type="button" onClick={() => void generateSections()} disabled={generating}>重新生成</NativeButton>
            <NativeButton className="native-action-button" type="button" onClick={() => void onCopyText(results.map((section) => visibleMarkdownCopyText(section.text)).join('\n\n---\n\n'))}>复制全部</NativeButton>
            <NativeButton className="native-action-button" type="button" onClick={() => void exportResults()}>导出结果</NativeButton>
            <NativeButton className="native-action-button" type="button" disabled={generating} onClick={resetResults}>返回候选</NativeButton>
          </div>
          <label className="material-section-random-export-field">
            <span>导出格式</span>
            <NativeMenu
              aria-label="正文随机导出格式"
              value={exportFormat}
              onChange={(event) => updatePreferences({ exportFormat: event.target.value as MaterialSectionRandomPreferences['exportFormat'] })}
            >
              <option value="txt">TXT</option><option value="json">JSON</option><option value="csv">CSV</option>
            </NativeMenu>
          </label>
          <div className="material-section-random-result-list">
            {results.slice(0, visibleResultCount).map((section, index) => (
              <article key={`${section.id}:${index}`}>
                <strong>{readableMarkdownTitle(section.title)}</strong>
                <p>{materialSectionListPreview(section)}</p>
                <details className="material-section-random-result-source">
                  <summary>展开原文</summary>
                  <pre>{section.text}</pre>
                </details>
              </article>
            ))}
          </div>
          <LoadMoreButton
            key={`${resultMeta?.generatedAt ?? 'pending'}:${resultTexts.length}`}
            hiddenCount={Math.max(0, results.length - visibleResultCount)}
            pageSize={MEDIA_RESULT_PAGE_SIZE}
            onLoad={loadMoreResults}
          />
          {/* 完整展示工具按需保留；紧凑列表不再被整页文档卡撑开。 */}
          <details className="material-section-random-full-results" onToggle={(event) => setFullResultsOpen(event.currentTarget.open)}>
            <summary>完整排版与操作</summary>
            {fullResultsOpen ? <>
              <small>{resultSummary}</small>
              <TextResultPreview
                items={resultTexts}
                visibleLimit={visibleResultCount}
                density="standard"
                displayMode="auto"
                displayConfig={displayConfig}
                expandedKeys={expandedKeys}
                showDiagnostics={showDiagnostics}
                onCopyDisplay={onCopyDisplay}
                onToggleExpanded={(key) => toggleExpanded(key)}
              />
            </> : null}
          </details>
        </section>
      ) : null}

      {!hasResults ? errorMessage && !includedSections.length ? (
        <NativeEmptyState
          icon={<DesignStateIcon name="file" />}
          title="暂无候选段落"
          description="选择正文内容或调整切分规则后重试。"
          action={<NativeButton className="native-action-button" type="button" onClick={() => setErrorMessage('')}>返回候选</NativeButton>}
        />
      ) : <div className="material-section-random-list" aria-label="正文切分候选">
        <BufferedSearchField aria-label="搜索正文候选段落" placeholder="搜索全部候选段落" value={candidateSearch} onValueChange={setCandidateSearch} disabled={generating} />
        <small>搜索仅改变显示，已选段落仍参与随机。共 {filteredSections.length} 段匹配。</small>
        {previewSections.map((section) => (
          <article className={includedIds.has(section.id) ? 'selected' : ''} key={section.id}>
            <NativeCheckbox
              checked={includedIds.has(section.id)}
              onChange={() => toggleSection(section.id)}
              disabled={generating}
              label={<span className="material-section-random-candidate">
                <strong>{readableMarkdownTitle(section.title)}</strong>
                <em>{materialSectionListPreview(section)}</em>
              </span>}
            />
            <details className="material-section-random-candidate-info">
              <summary>识别详情</summary>
              <small>{section.reasonLabel} · 置信度 {smartSeparatorConfidenceLabel(section.confidence)} · {section.text.replace(/\s/g, '').length} 字</small>
            </details>
          </article>
        ))}
        {!filteredSections.length ? <p className="helper-text">没有匹配的候选段落，可清空搜索查看全部。</p> : null}
        {filteredSections.length > previewSections.length ? (
          <NativeButton className="native-action-button" type="button" disabled={generating} onClick={() => setCandidatePage({ key: candidatePageKey, count: Math.min(filteredSections.length, candidateCount + MATERIAL_SECTION_PREVIEW_LIMIT) })}>继续显示 {Math.min(MATERIAL_SECTION_PREVIEW_LIMIT, filteredSections.length - previewSections.length)} 段候选</NativeButton>
        ) : null}
      </div> : null}
      {!hasResults && analysis.warning ? (
        <details className="material-section-random-analysis-notes">
          <summary>识别说明</summary>
          <div className={`material-section-random-notice ${analysis.confidence}`}>{analysis.warning}</div>
        </details>
      ) : null}
    </section>
  )
}

// 列表只省略与标题重复的首行，原文、复制、导出和历史仍使用完整 section.text。
function materialSectionListPreview(section: MaterialSection) {
  const lines = section.text.replace(/\r\n?/g, '\n').trim().split('\n')
  if (readableMarkdownTitle(lines[0] ?? '').trim() === readableMarkdownTitle(section.title).trim()) lines.shift()
  return readableMarkdownPreview(lines.join('\n')) || readableMarkdownPreview(section.text)
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : typeof error === 'string' ? error : ''
}