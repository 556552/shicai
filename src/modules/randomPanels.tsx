import { RANDOM_SIMULATION_MAX_ITERATIONS } from './appRuntimeConstants'
import { BarChart3, Download, RotateCcw, Save, Trash2 } from 'lucide-react'
import { memo, useState, type ReactNode } from 'react'
import type { ExtendedOutputFormat } from '../random'
import { normalizeRandomWeight, type RandomExcludeScope, type RandomFairnessMode, type RandomWeightMode } from '../randomEngine'
import {
  MAX_GENERATION_COUNT,
  OUTPUT_FORMATS,
  RANDOM_EXCLUDE_SCOPES,
  RANDOM_FAIRNESS_MODES,
  RANDOM_WEIGHT_MODES,
  type MaterialGroup,
  type RandomSimulationRow,
  type RandomStatsRow,
} from './appSupport'
import type { GenerationPreset } from './generationSource'
import {
  BufferedTextField,
  NativeButton,
  NativeMenu,
  NativeSegmentedControl,
  NativeCheckbox
} from '../ui/native'

export type GenerationSettingsLayersProps = {
  basic: ReactNode
  advanced: ReactNode
}

export function GenerationSettingsLayers({ basic, advanced }: GenerationSettingsLayersProps) {
  const [level, setLevel] = useState<'basic' | 'advanced'>('basic')

  return (
    <section className="generation-settings-layers" data-settings-level={level}>
      <div className="generation-settings-level">
        <div>
          <strong>生成设置</strong>
          <small>{level === 'basic' ? '完成常用生成配置' : '精细控制随机、公平性与展示'}</small>
        </div>
        <NativeSegmentedControl
          label="生成设置层级"
          value={level}
          onChange={setLevel}
          options={[
            { value: 'basic', label: '基础' },
            { value: 'advanced', label: '高级', testId: 'generation-advanced-toggle' },
          ]}
        />
      </div>
      <div className="generation-settings-content">
        {level === 'basic' ? basic : advanced}
      </div>
    </section>
  )
}

type FairnessRateRow = {
  actualRate: number
  deviation: number
  expectedRate: number
  hitCount: number
  itemId: number
  label: string
  missRounds: number
  weight: number
}

type FairnessIssueRow = {
  detail: string
  itemId: number
  label: string
  level: 'high' | 'medium'
  value: string
}

function formatPercent(value: number) {
  if (!Number.isFinite(value)) return '0.00%'
  return `${(value * 100).toFixed(value < 0.001 && value > 0 ? 3 : 2)}%`
}

function formatSignedPercent(value: number) {
  if (!Number.isFinite(value)) return '0.00%'
  return `${value >= 0 ? '+' : ''}${(value * 100).toFixed(2)}%`
}

function randomStatsLabel(row: Pick<RandomStatsRow, 'title' | 'value'>) {
  return row.title?.trim() || row.value
}

function randomStatsWeight(row: RandomStatsRow, weightMode: RandomWeightMode) {
  if (!row.enabled) return 0
  if (weightMode === 'equal') return 1
  return normalizeRandomWeight(row.weight)
}

function createExpectedRateLookup(rows: RandomStatsRow[], weightMode: RandomWeightMode, groupRatios: Record<number, number>) {
  if (weightMode === 'groupRatio') {
    const groupTotals = new Map<number, number>()
    for (const item of rows) {
      const weight = normalizeRandomWeight(item.weight)
      if (!item.enabled || weight <= 0) continue
      groupTotals.set(item.groupId, (groupTotals.get(item.groupId) ?? 0) + weight)
    }
    const weightedRows = rows.map((item) => {
      const weight = normalizeRandomWeight(item.weight)
      const groupTotal = groupTotals.get(item.groupId) ?? 0
      const ratio = normalizeRandomWeight(groupRatios[item.groupId] ?? 1)
      return item.enabled && weight > 0 && groupTotal > 0 ? (weight / groupTotal) * ratio : 0
    })
    const total = weightedRows.reduce((sum, value) => sum + value, 0)
    const rates = new Map<number, number>()
    rows.forEach((item, index) => {
      if (!rates.has(item.itemId)) rates.set(item.itemId, total > 0 ? weightedRows[index] / total : 0)
    })
    return (row: RandomStatsRow) => !Number.isNaN(row.itemId) ? rates.get(row.itemId) ?? 0 : 0
  }
  const total = rows.reduce((sum, item) => sum + randomStatsWeight(item, weightMode), 0)
  return (row: RandomStatsRow) => total > 0 ? randomStatsWeight(row, weightMode) / total : 0
}

// eslint-disable-next-line react-refresh/only-export-components
export function buildFairnessRateRows(
  rows: RandomStatsRow[],
  simulationRows: RandomSimulationRow[],
  weightMode: RandomWeightMode,
  groupRatios: Record<number, number>,
) {
  const totalHits = rows.reduce((sum, row) => sum + row.hitCount, 0)
  const expectedByItemId = new Map(simulationRows.map((row) => [String(row.itemId), row.expectedRate]))
  // 缺少模拟概率时才汇总一次权重，避免对每条统计重复扫描整个候选集。
  let expectedRateForRow: ReturnType<typeof createExpectedRateLookup> | undefined
  return rows
    .map((row) => {
      const actualRate = totalHits > 0 ? row.hitCount / totalHits : 0
      const expectedRate = expectedByItemId.get(String(row.itemId)) ?? (row.enabled ? (expectedRateForRow ??= createExpectedRateLookup(rows, weightMode, groupRatios))(row) : 0)
      return {
        actualRate,
        deviation: Math.abs(actualRate - expectedRate),
        expectedRate,
        hitCount: row.hitCount,
        itemId: row.itemId,
        label: randomStatsLabel(row),
        missRounds: row.missRounds,
        weight: row.weight,
      }
    })
    .sort((left, right) => right.deviation - left.deviation || right.hitCount - left.hitCount)
}

function buildWeightIssues(rows: RandomStatsRow[], rateRows: FairnessRateRow[]) {
  const activeRows = rows.filter((row) => row.enabled && normalizeRandomWeight(row.weight) > 0)
  const weights = activeRows.map((row) => normalizeRandomWeight(row.weight)).sort((left, right) => left - right)
  const medianWeight = weights.length ? weights[Math.floor(weights.length / 2)] : 1
  const rateById = new Map(rateRows.map((row) => [row.itemId, row]))
  return rows
    .map((row): FairnessIssueRow | null => {
      const rate = rateById.get(row.itemId)
      if (!row.enabled && row.hitCount > 0) {
        return {
          detail: '已停用但保留历史命中',
          itemId: row.itemId,
          label: randomStatsLabel(row),
          level: 'medium',
          value: `${row.hitCount} 次`,
        }
      }
      const normalizedWeight = normalizeRandomWeight(row.weight)
      if (row.enabled && normalizedWeight <= 0 && row.hitCount > 0) {
        return {
          detail: '权重为 0 但存在命中记录',
          itemId: row.itemId,
          label: randomStatsLabel(row),
          level: 'high',
          value: `命中 ${row.hitCount}`,
        }
      }
      if (row.enabled && medianWeight > 0 && normalizedWeight >= medianWeight * 5 && (!rate || rate.actualRate < rate.expectedRate * 0.5)) {
        return {
          detail: '高权重但实际命中偏低',
          itemId: row.itemId,
          label: randomStatsLabel(row),
          level: 'medium',
          value: `权重 ${normalizedWeight}`,
        }
      }
      if (row.enabled && medianWeight > 0 && normalizedWeight <= medianWeight * 0.2 && rate && rate.actualRate > Math.max(0.05, rate.expectedRate * 2)) {
        return {
          detail: '低权重但实际命中偏高',
          itemId: row.itemId,
          label: randomStatsLabel(row),
          level: 'medium',
          value: formatPercent(rate.actualRate),
        }
      }
      return null
    })
    .filter((row): row is FairnessIssueRow => Boolean(row))
    .sort((left, right) => (left.level === right.level ? 0 : left.level === 'high' ? -1 : 1))
}

export type GenerationPresetPanelProps = {
  presets: GenerationPreset[]
  selectedPresetId: number | null
  selectedPreset: GenerationPreset | null
  presetName: string
  statusOk: boolean
  busy: boolean
  onPresetSelect: (presetId: number | null) => void
  onPresetNameChange: (value: string) => void
  onSavePreset: () => void | Promise<void>
  onDeletePreset: () => void | Promise<void>
  management?: boolean
}

function GenerationPresetPanelInner({
  presets,
  selectedPresetId,
  selectedPreset,
  presetName,
  statusOk,
  busy,
  onPresetSelect,
  onPresetNameChange,
  onSavePreset,
  onDeletePreset,
  management = true,
}: GenerationPresetPanelProps) {
  return (
    <div className={management ? 'preset-panel' : 'preset-panel compact'}>
      <label>
        <span>规则预设</span>
        <NativeMenu
          value={selectedPresetId ?? ''}
          onChange={
            (event) => {
            const value = event.target.value
            onPresetSelect(value ? Number(value) : null)
          }}
        >
          <option value="">选择预设</option>
          {presets.map(
            (preset) => (
            <option value={preset.id} key={preset.id}>
              {preset.name}
            </option>
          ))}
        </NativeMenu>
      </label>
      {management ? (
        <>
          <label>
            <span>预设名称</span>
            <BufferedTextField
              value={presetName}
              onValueChange={onPresetNameChange}
              placeholder="例如：常用 100 条"
            />
          </label>
          <div className="button-row stretch">
            <NativeButton className="native-action-button" onClick={onSavePreset} disabled={!statusOk || busy}>
              <Save size={17} />
              <span>保存预设</span>
            </NativeButton>
            <NativeButton
              className="native-action-button danger-text"
              onClick={onDeletePreset}
              disabled={!statusOk || busy || !selectedPreset}
            >
              <Trash2 size={17} />
              <span>删除</span>
            </NativeButton>
          </div>
        </>
      ) : null}
    </div>
  )
}

export const GenerationPresetPanel = memo(GenerationPresetPanelInner)

export type GenerationBasicsPanelProps = {
  generationCount: number
  outputFormat: ExtendedOutputFormat
  outputTemplate: string
  showOutputFormat?: boolean
  onGenerationCountChange: (value: number) => void
  onOutputFormatChange: (value: ExtendedOutputFormat) => void
  onOutputTemplateChange: (value: string) => void
}

function GenerationBasicsPanelInner({
  generationCount,
  outputFormat,
  outputTemplate,
  showOutputFormat = true,
  onGenerationCountChange,
  onOutputFormatChange,
  onOutputTemplateChange,
}: GenerationBasicsPanelProps) {
  return (
    <>
      <div className="form-grid">
        <label>
          <span>生成数量</span>
          <BufferedTextField
            aria-label="生成数量"
            data-testid="generation-count"
            type="number"
            min={1}
            max={MAX_GENERATION_COUNT}
            value={generationCount}
            onValueChange={(value) => onGenerationCountChange(Number(value))}
          />
        </label>
        {showOutputFormat ? <label>
          <span>输出格式</span>
          <NativeMenu
            value={outputFormat}
            onChange={
              (event) => onOutputFormatChange(event.target.value as ExtendedOutputFormat)}
          >
            {OUTPUT_FORMATS.map(
              (format) => (
              <option value={format.value} key={format.value}>
                {format.label}
              </option>
            ))}
          </NativeMenu>
        </label> : null}
      </div>

      {showOutputFormat && outputFormat === 'template' ? (
        <label className="template-box">
          <span>输出模板</span>
          <BufferedTextField
            value={outputTemplate}
            onValueChange={onOutputTemplateChange}
            placeholder="{序号}. {内容}"
          />
        </label>
      ) : null}
    </>
  )
}

export const GenerationBasicsPanel = memo(GenerationBasicsPanelInner)

export type RandomRulePanelProps = {
  randomSeed: string
  randomWeightMode: RandomWeightMode
  useMixedGroups: boolean
  tagOptions: string[]
  randomTagFilter: string
  randomTypeFilter: string
  randomTagQuotaText: string
  randomTypeQuotaText: string
  randomCustomFieldFilterText: string
  randomCustomFieldQuotaText: string
  recentHistoryExcludeCount: number
  excludePreviousResult: boolean
  randomExcludeScope: RandomExcludeScope
  randomFairnessMode: RandomFairnessMode
  randomCooldownRounds: number
  randomRecentPenalty: number
  randomPityAfterMisses: number
  randomLongMissedBoost: number
  randomMaxBoost: number
  candidateText: string
  onRandomSeedChange: (value: string) => void
  onRandomWeightModeChange: (value: RandomWeightMode) => void
  onRandomTagFilterChange: (value: string) => void
  onRandomTypeFilterChange: (value: '' | 'text' | 'image' | 'gallery' | 'mixed') => void
  onRandomTagQuotaTextChange: (value: string) => void
  onRandomTypeQuotaTextChange: (value: string) => void
  onRandomCustomFieldFilterTextChange: (value: string) => void
  onRandomCustomFieldQuotaTextChange: (value: string) => void
  onRecentHistoryExcludeCountChange: (value: number) => void
  onExcludePreviousResultChange: (value: boolean) => void
  onRandomExcludeScopeChange: (value: RandomExcludeScope) => void
  onRandomFairnessModeChange: (value: RandomFairnessMode) => void
  onRandomCooldownRoundsChange: (value: number) => void
  onRandomRecentPenaltyChange: (value: number) => void
  onRandomPityAfterMissesChange: (value: number) => void
  onRandomLongMissedBoostChange: (value: number) => void
  onRandomMaxBoostChange: (value: number) => void
}

function RandomRulePanelInner({
  randomSeed,
  randomWeightMode,
  useMixedGroups,
  tagOptions,
  randomTagFilter,
  randomTypeFilter,
  randomTagQuotaText,
  randomTypeQuotaText,
  randomCustomFieldFilterText,
  randomCustomFieldQuotaText,
  recentHistoryExcludeCount,
  excludePreviousResult,
  randomExcludeScope,
  randomFairnessMode,
  randomCooldownRounds,
  randomRecentPenalty,
  randomPityAfterMisses,
  randomLongMissedBoost,
  randomMaxBoost,
  candidateText,
  onRandomSeedChange,
  onRandomWeightModeChange,
  onRandomTagFilterChange,
  onRandomTypeFilterChange,
  onRandomTagQuotaTextChange,
  onRandomTypeQuotaTextChange,
  onRandomCustomFieldFilterTextChange,
  onRandomCustomFieldQuotaTextChange,
  onRecentHistoryExcludeCountChange,
  onExcludePreviousResultChange,
  onRandomExcludeScopeChange,
  onRandomFairnessModeChange,
  onRandomCooldownRoundsChange,
  onRandomRecentPenaltyChange,
  onRandomPityAfterMissesChange,
  onRandomLongMissedBoostChange,
  onRandomMaxBoostChange,
}: RandomRulePanelProps) {
  return (
    <div className="rule-panel">
      <label>
        <span>固定随机种子</span>
        <BufferedTextField
          data-testid="generation-fixed-seed"
          value={randomSeed}
          onValueChange={onRandomSeedChange}
          placeholder="留空则每次随机"
        />
      </label>
      <label>
        <span>权重模式</span>
        <NativeMenu
          value={useMixedGroups ? 'groupRatio' : randomWeightMode}
          disabled={useMixedGroups}
          onChange={
            (event) => onRandomWeightModeChange(event.target.value as RandomWeightMode)}
        >
          {useMixedGroups ? <option value="groupRatio">按素材库比例</option> : null}
          {RANDOM_WEIGHT_MODES.map(
            (mode) => (
            <option value={mode.value} key={mode.value}>
              {mode.label}
            </option>
          ))}
        </NativeMenu>
      </label>
      <NativeCheckbox
        rootClassName="native-toggle"
        label="排除上次结果"
          checked={excludePreviousResult}
          onChange={
            (event) => onExcludePreviousResultChange(event.target.checked)}
      />
      <label>
        <span>排除范围</span>
        <NativeMenu
          value={randomExcludeScope}
          disabled={!excludePreviousResult}
          onChange={
            (event) => onRandomExcludeScopeChange(event.target.value as RandomExcludeScope)}
        >
          {RANDOM_EXCLUDE_SCOPES.map(
            (scope) => (
            <option value={scope.value} key={scope.value}>
              {scope.label}
            </option>
          ))}
        </NativeMenu>
      </label>
      <label>
        <span>随机策略</span>
        <NativeMenu
          value={randomFairnessMode}
          onChange={
            (event) => onRandomFairnessModeChange(event.target.value as RandomFairnessMode)}
        >
          {RANDOM_FAIRNESS_MODES.map(
            (mode) => (
            <option value={mode.value} key={mode.value}>
              {mode.label}
            </option>
          ))}
        </NativeMenu>
      </label>
      <label>
        <span>标签过滤</span>
        <NativeMenu
          value={randomTagFilter}
          onChange={
            (event) => onRandomTagFilterChange(event.target.value)}
        >
          <option value="">全部标签</option>
          {tagOptions.map(
            (tag) => (
            <option value={tag} key={tag}>
              #{tag}
            </option>
          ))}
        </NativeMenu>
      </label>
      <label>
        <span>类型过滤</span>
        <NativeMenu
          value={randomTypeFilter}
          onChange={
            (event) => onRandomTypeFilterChange(event.target.value as '' | 'text' | 'image' | 'gallery' | 'mixed')}
        >
          <option value="">全部类型</option>
          <option value="text">文本</option>
          <option value="image">单图</option>
          <option value="gallery">多图</option>
          <option value="mixed">图文</option>
        </NativeMenu>
      </label>
      <label>
        <span>自定义字段过滤</span>
        <BufferedTextField value={randomCustomFieldFilterText} onValueChange={onRandomCustomFieldFilterTextChange} placeholder="难度=困难, 耗时<=30" />
      </label>
      <label>
        <span>标签配额</span>
        <BufferedTextField
          value={randomTagQuotaText}
          onValueChange={onRandomTagQuotaTextChange}
          placeholder="重点=2, 示例=1"
        />
      </label>
      <label>
        <span>类型配额</span>
        <BufferedTextField
          value={randomTypeQuotaText}
          onValueChange={onRandomTypeQuotaTextChange}
          placeholder="text=3, image=1"
        />
      </label>
      <label>
        <span>自定义字段配额</span>
        <BufferedTextField value={randomCustomFieldQuotaText} onValueChange={onRandomCustomFieldQuotaTextChange} placeholder="难度=困难:2" />
      </label>
      <label>
        <span>最近 N 次排除</span>
        <BufferedTextField
          type="number"
          min={0}
          max={50}
          value={recentHistoryExcludeCount}
          onValueChange={(value) => onRecentHistoryExcludeCountChange(Number(value))}
        />
      </label>
      {randomFairnessMode === 'cooldown' || randomFairnessMode === 'decay' || randomFairnessMode === 'balanced' ? (
        <label>
          <span>冷却轮数</span>
          <BufferedTextField
            type="number"
            min={0}
            max={50}
            value={randomCooldownRounds}
            onValueChange={(value) => onRandomCooldownRoundsChange(Number(value))}
          />
        </label>
      ) : null}
      {randomFairnessMode === 'decay' || randomFairnessMode === 'balanced' ? (
        <label>
          <span>近期降权</span>
          <BufferedTextField
            type="number"
            min={0}
            max={0.95}
            step={0.05}
            value={randomRecentPenalty}
            onValueChange={(value) => onRandomRecentPenaltyChange(Number(value))}
          />
        </label>
      ) : null}
      {randomFairnessMode === 'pity' || randomFairnessMode === 'balanced' ? (
        <>
          <label>
            <span>未中加权起始轮数</span>
            <BufferedTextField
              type="number"
              min={1}
              max={200}
              value={randomPityAfterMisses}
              onValueChange={(value) => onRandomPityAfterMissesChange(Number(value))}
            />
          </label>
          <label>
            <span>未中提升</span>
            <BufferedTextField
              type="number"
              min={0}
              max={10}
              step={0.1}
              value={randomLongMissedBoost}
              onValueChange={(value) => onRandomLongMissedBoostChange(Number(value))}
            />
          </label>
          <label>
            <span>提升上限</span>
            <BufferedTextField
              type="number"
              min={1}
              max={20}
              step={0.5}
              value={randomMaxBoost}
              onValueChange={(value) => onRandomMaxBoostChange(Number(value))}
            />
          </label>
        </>
      ) : null}
      <small>{candidateText}</small>
    </div>
  )
}

export const RandomRulePanel = memo(RandomRulePanelInner)

export type RandomStatsPanelProps = {
  rows: RandomStatsRow[]
  loading: boolean
  disabled: boolean
  onLoad: () => void | Promise<void>
  onClearCurrent: () => void | Promise<void>
  onClearAll: () => void | Promise<void>
  onExport: () => void | Promise<void>
}

function RandomStatsPanelInner({
  rows,
  loading,
  disabled,
  onLoad,
  onClearCurrent,
  onClearAll,
  onExport,
}: RandomStatsPanelProps) {
  const totalHits = rows.reduce((sum, row) => sum + row.hitCount, 0)
  const totalMisses = rows.reduce((sum, row) => sum + row.missRounds, 0)
  const visibleRows = rows.slice(0, 10)

  return (
    <div className="random-diagnostic-panel">
      <div className="random-diagnostic-head">
        <div>
          <strong>随机统计</strong>
          <small>{rows.length ? `${rows.length} 条 · 命中 ${totalHits} · 未中轮数 ${totalMisses}` : '暂无统计'}</small>
        </div>
        <div className="button-row">
          <NativeButton className="native-action-button" type="button" onClick={onLoad} disabled={disabled || loading}>
            <RotateCcw size={16} />
            <span>{loading ? '读取中' : '刷新'}</span>
          </NativeButton>
          <NativeButton className="native-action-button" type="button" onClick={onExport} disabled={disabled || !rows.length}>
            <Download size={16} />
            <span>导出</span>
          </NativeButton>
        </div>
      </div>
      {visibleRows.length ? (
        <div className="random-table">
          <div className="random-table-head">
            <span>素材</span>
            <span>命中</span>
            <span>未中</span>
            <span>最近</span>
          </div>
          {visibleRows.map(
            (row) => (
            <div className="random-table-row" key={row.itemId}>
              <strong title={row.value}>{row.title || row.value}</strong>
              <span>{row.hitCount}</span>
              <span>{row.missRounds}</span>
              <span>{row.lastHitAt || '-'}</span>
            </div>
          ))}
        </div>
      ) : null}
      <div className="button-row stretch">
        <NativeButton className="native-action-button danger-text" type="button" onClick={onClearCurrent} disabled={disabled || loading}>
          <Trash2 size={16} />
          <span>清空当前库</span>
        </NativeButton>
        <NativeButton className="native-action-button danger-text" type="button" onClick={onClearAll} disabled={disabled || loading}>
          <Trash2 size={16} />
          <span>清空全部</span>
        </NativeButton>
      </div>
    </div>
  )
}

export const RandomStatsPanel = memo(RandomStatsPanelInner)

export type RandomPoolStatusPanelProps = {
  availableCount: number
  uniqueCount: number
  quotaSummary: string
  warnings: string[]
  errors: string[]
}

function RandomPoolStatusPanelInner({
  availableCount,
  uniqueCount,
  quotaSummary,
  warnings,
  errors,
}: RandomPoolStatusPanelProps) {
  return (
    <div className={errors.length ? 'random-pool-status has-error' : 'random-pool-status'}>
      <div className="random-pool-status-head">
        <div>
          <strong>可用池 {availableCount} 条</strong>
          <small>去重后 {uniqueCount} 条{quotaSummary ? ` · ${quotaSummary}` : ''}</small>
        </div>
      </div>
      {errors.map(
        (message) => (
        <small className="random-risk error" key={message}>{message}</small>
      ))}
      {warnings.map(
        (message) => (
        <small className="random-risk warning" key={message}>{message}</small>
      ))}
    </div>
  )
}

export const RandomPoolStatusPanel = memo(RandomPoolStatusPanelInner)

export type RandomSimulationPanelProps = {
  rows: RandomSimulationRow[]
  running: boolean
  disabled: boolean
  onRun: (iterations: number) => void | Promise<void>
}

function RandomSimulationPanelInner({
  rows,
  running,
  disabled,
  onRun,
}: RandomSimulationPanelProps) {
  const visibleRows = rows.slice(0, 10)
  const totalHits = rows.reduce((sum, row) => sum + row.hits, 0)

  return (
    <div className="random-diagnostic-panel">
      <div className="random-diagnostic-head">
        <div>
          <strong>单抽概率模拟</strong>
          <small>{rows.length ? `${totalHits} 次命中 · 固定当前状态` : '按当前筛选与权重模拟，不推进历史'}</small>
        </div>
        <div className="button-row">
          <NativeButton className="native-action-button" type="button" onClick={
            () => onRun(1000)} disabled={disabled || running}>
            <BarChart3 size={16} />
            <span>1,000</span>
          </NativeButton>
          <NativeButton className="native-action-button" type="button" onClick={
            () => onRun(RANDOM_SIMULATION_MAX_ITERATIONS)} disabled={disabled || running}>
            <BarChart3 size={16} />
            <span>{running ? '模拟中' : RANDOM_SIMULATION_MAX_ITERATIONS.toLocaleString()}</span>
          </NativeButton>
        </div>
      </div>
      {visibleRows.length ? (
        <div className="random-table simulation">
          <div className="random-table-head">
            <span>素材</span>
            <span>命中率</span>
            <span>期望</span>
            <span>偏差</span>
          </div>
          {visibleRows.map(
            (row) => (
            <div className="random-table-row" key={row.itemId}>
              <strong title={row.value}>{row.value}</strong>
              <span>{(row.rate * 100).toFixed(2)}%</span>
              <span>{(row.expectedRate * 100).toFixed(2)}%</span>
              <span>{(row.deviation * 100).toFixed(2)}%</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export const RandomSimulationPanel = memo(RandomSimulationPanelInner)

export type RandomFairnessAnalysisPanelProps = {
  groupRatios: Record<number, number>
  pityAfterMisses: number
  rows: RandomStatsRow[]
  simulationRows: RandomSimulationRow[]
  weightMode: RandomWeightMode
}

function RandomFairnessAnalysisPanelInner({
  groupRatios,
  pityAfterMisses,
  rows,
  simulationRows,
  weightMode,
}: RandomFairnessAnalysisPanelProps) {
  const rateRows = buildFairnessRateRows(rows, simulationRows, weightMode, groupRatios)
  const longMissThreshold = Math.max(3, Math.floor(Number(pityAfterMisses) || 8))
  const allLongMissRows = rows
    .filter((row) => row.enabled && row.missRounds >= longMissThreshold)
    .sort((left, right) => right.missRounds - left.missRounds || left.hitCount - right.hitCount)
  const longMissRows = allLongMissRows.slice(0, 6)
  const allWeightIssues = buildWeightIssues(rows, rateRows)
  const weightIssues = allWeightIssues.slice(0, 6)
  const deviationRows = rateRows.filter((row) => row.hitCount > 0 || row.expectedRate > 0).slice(0, 6)
  const simulationDeviationRows = simulationRows.slice(0, 6)
  const averageDeviation = rateRows.length
    ? rateRows.reduce((sum, row) => sum + row.deviation, 0) / rateRows.length
    : 0
  const maxSimulationDeviation = simulationRows[0]?.deviation ?? 0

  return (
    <div className="random-diagnostic-panel fairness-analysis-panel">
      <div className="random-diagnostic-head">
        <div>
          <strong>随机公平性分析</strong>
          <small>{rows.length ? `${rows.length} 条统计 · 平均偏差 ${formatPercent(averageDeviation)}` : '暂无随机统计'}</small>
        </div>
      </div>

      <div className="fairness-summary-grid">
        <span>
          <small>期望偏差</small>
          <strong>{formatPercent(averageDeviation)}</strong>
        </span>
        <span>
          <small>长期未中</small>
          <strong>{allLongMissRows.length}</strong>
        </span>
        <span>
          <small>权重异常</small>
          <strong>{allWeightIssues.length}</strong>
        </span>
        <span>
          <small>模拟最大偏差</small>
          <strong>{formatPercent(maxSimulationDeviation)}</strong>
        </span>
      </div>

      {deviationRows.length ? (
        <section className="fairness-section">
          <div className="fairness-section-head">
            <strong>期望 vs 实际命中率</strong>
            <small>{simulationRows.length ? '按模拟有效权重计算' : '按当前权重估算'}</small>
          </div>
          <div className="random-table fairness">
            <div className="random-table-head">
              <span>素材</span>
              <span>实际</span>
              <span>期望</span>
              <span>偏差</span>
            </div>
            {deviationRows.map((row) => (
              <div className="random-table-row" key={row.itemId}>
                <strong title={row.label}>{row.label}</strong>
                <span>{formatPercent(row.actualRate)}</span>
                <span>{formatPercent(row.expectedRate)}</span>
                <span>{formatSignedPercent(row.actualRate - row.expectedRate)}</span>
              </div>
            ))}
          </div>
        </section>
      ) : (
        <small className="fairness-empty">生成后刷新随机统计即可查看命中率偏差。</small>
      )}

      {longMissRows.length ? (
        <section className="fairness-section">
          <div className="fairness-section-head">
            <strong>长期未中素材</strong>
            <small>阈值 {longMissThreshold} 轮</small>
          </div>
          <div className="fairness-list">
            {longMissRows.map((row) => (
              <span key={row.itemId}>
                <strong title={randomStatsLabel(row)}>{randomStatsLabel(row)}</strong>
                <em>{row.missRounds} 轮未中 · 权重 {row.weight}</em>
              </span>
            ))}
          </div>
        </section>
      ) : null}

      {weightIssues.length ? (
        <section className="fairness-section">
          <div className="fairness-section-head">
            <strong>权重异常素材</strong>
            <small>{weightIssues.length} 项</small>
          </div>
          <div className="fairness-list">
            {weightIssues.map((row) => (
              <span className={row.level === 'high' ? 'high' : undefined} key={`${row.itemId}:${row.detail}`}>
                <strong title={row.label}>{row.label}</strong>
                <em>{row.detail} · {row.value}</em>
              </span>
            ))}
          </div>
        </section>
      ) : null}

      {simulationDeviationRows.length ? (
        <section className="fairness-section">
          <div className="fairness-section-head">
            <strong>模拟结果偏差</strong>
            <small>{simulationRows.reduce((sum, row) => sum + row.hits, 0).toLocaleString()} 次命中</small>
          </div>
          <div className="fairness-list compact">
            {simulationDeviationRows.map((row) => (
              <span key={row.itemId}>
                <strong title={row.value}>{row.value}</strong>
                <em>实际 {formatPercent(row.rate)} · 期望 {formatPercent(row.expectedRate)} · 偏差 {formatPercent(row.deviation)}</em>
              </span>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  )
}

export const RandomFairnessAnalysisPanel = memo(RandomFairnessAnalysisPanelInner)

export type MixedGroupsPanelProps = {
  groups: MaterialGroup[]
  useMixedGroups: boolean
  selectedMixedGroupIds: Set<number>
  groupRatios: Record<number, number>
  groupQuotas: Record<number, number>
  onUseMixedGroupsChange: (value: boolean) => void
  onMixedGroupSelectionChange: (groupId: number, selected: boolean) => void
  onGroupRatioChange: (groupId: number, ratio: number) => void
  onGroupQuotaChange: (groupId: number, count: number) => void
}

function MixedGroupsPanelInner({
  groups,
  useMixedGroups,
  selectedMixedGroupIds,
  groupRatios,
  groupQuotas,
  onUseMixedGroupsChange,
  onMixedGroupSelectionChange,
  onGroupRatioChange,
  onGroupQuotaChange,
}: MixedGroupsPanelProps) {
  return (
    <div className="mix-panel">
      <NativeCheckbox
        rootClassName="native-toggle"
        label="多素材库混合"
          checked={useMixedGroups}
          onChange={
            (event) => onUseMixedGroupsChange(event.target.checked)}
      />

      {useMixedGroups ? (
        <div className="mix-list">
          {groups.map(
            (group) => (
            <label className="mix-row" key={group.id}>
              <span>
                <NativeCheckbox
                  bare
                  checked={selectedMixedGroupIds.has(group.id)}
                  onChange={(event) => onMixedGroupSelectionChange(group.id, event.target.checked)}
                />
                {group.name}
              </span>
              <BufferedTextField
                type="number"
                min={0}
                step={0.1}
                value={groupRatios[group.id] ?? 1}
                onValueChange={(value) => onGroupRatioChange(group.id, Number(value))}
              />
              <BufferedTextField
                type="number"
                min={0}
                step={1}
                value={groupQuotas[group.id] ?? 0}
                title="素材库配额"
                onValueChange={(value) => onGroupQuotaChange(group.id, Number(value))}
              />
            </label>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export const MixedGroupsPanel = memo(MixedGroupsPanelInner)

export type GenerationOptionsPanelProps = {
  allowRepeat: boolean
  includeIndex: boolean
  onAllowRepeatChange: (value: boolean) => void
  onIncludeIndexChange: (value: boolean) => void
}

function GenerationOptionsPanelInner({
  allowRepeat,
  includeIndex,
  onAllowRepeatChange,
  onIncludeIndexChange,
}: GenerationOptionsPanelProps) {
  return (
    <div className="option-grid">
      <NativeCheckbox
        rootClassName="native-toggle"
        label="允许重复"
          checked={allowRepeat}
          onChange={
            (event) => onAllowRepeatChange(event.target.checked)}
      />
      <NativeCheckbox
        rootClassName="native-toggle"
        label="带序号"
          checked={includeIndex}
          onChange={
            (event) => onIncludeIndexChange(event.target.checked)}
      />
    </div>
  )
}

export const GenerationOptionsPanel = memo(GenerationOptionsPanelInner)
