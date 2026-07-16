import { Copy, Download, Maximize2, Settings } from 'lucide-react'
import type { ResultDisplayMode } from '../displayEngine'
import type { ResultDensity } from '../resultTypes'
import { ResultDisplayModeToggle, ResultDensityToggle } from '../resultView'
import { NativeButton, NativeInspectorSection } from '../ui/native'
import {
  DisplayConfigInspectorPanel,
  type DisplayConfigInspectorPanelProps,
} from './moduleInspectors'
import {
  GenerationBasicsPanel,
  GenerationOptionsPanel,
  GenerationPresetPanel,
  GenerationSettingsLayers,
  MixedGroupsPanel,
  RandomFairnessAnalysisPanel,
  RandomPoolStatusPanel,
  RandomRulePanel,
  RandomSimulationPanel,
  RandomStatsPanel,
  type GenerationBasicsPanelProps,
  type GenerationOptionsPanelProps,
  type GenerationPresetPanelProps,
  type MixedGroupsPanelProps,
  type RandomFairnessAnalysisPanelProps,
  type RandomPoolStatusPanelProps,
  type RandomRulePanelProps,
  type RandomSimulationPanelProps,
  type RandomStatsPanelProps,
} from './randomPanels'

type ResultSummary = {
  count: number
  densityLabel: string
  displayLabel: string
  sourceLabel: string
  text: string
  onCopy: () => void
  onExport: () => void
  onFullscreen: () => void
}

type DisplaySettings = {
  density: ResultDensity
  diagnosticsVisible: boolean
  mode: ResultDisplayMode
  onDensityChange: (density: ResultDensity) => void
  onDiagnosticsVisibleChange: (visible: boolean) => void
  onModeChange: (mode: ResultDisplayMode) => void
}

export type GeneratorInspectorProps = {
  basics: GenerationBasicsPanelProps
  display: DisplaySettings
  displayConfig?: DisplayConfigInspectorPanelProps
  fairness: RandomFairnessAnalysisPanelProps
  mixedGroups: MixedGroupsPanelProps
  options: GenerationOptionsPanelProps
  pool: RandomPoolStatusPanelProps
  preset: GenerationPresetPanelProps
  result: ResultSummary
  rule: RandomRulePanelProps
  simulation: RandomSimulationPanelProps
  stats: RandomStatsPanelProps
}

/** Keeps generator presentation independent from the application orchestration layer. */
export function GeneratorInspector({
  basics,
  display,
  displayConfig,
  fairness,
  mixedGroups,
  options,
  pool,
  preset,
  result,
  rule,
  simulation,
  stats,
}: GeneratorInspectorProps) {
  const displayControls = (
    <>
      <ResultDisplayModeToggle mode={display.mode} onChange={display.onModeChange} />
      <ResultDensityToggle density={display.density} onChange={display.onDensityChange} />
    </>
  )

  return (
    <div className="tab-page generator-page module-inspector-page">
      <NativeInspectorSection
        eyebrow="结果"
        title={`${result.count} 条`}
        actions={(
          <NativeButton
            className="native-icon-action compact"
            type="button"
            title="全屏预览"
            onClick={result.onFullscreen}
            disabled={!result.text}
          >
            <Maximize2 size={15} />
          </NativeButton>
        )}
      >
        <div className="module-inspector-stats">
          <span>来源</span>
          <strong>{result.sourceLabel}</strong>
          <span>展示</span>
          <strong>{result.displayLabel} · {result.densityLabel}</strong>
        </div>
        <div className="button-row stretch">
          <NativeButton className="native-action-button" type="button" onClick={result.onCopy} disabled={!result.text}>
            <Copy size={16} />
            <span>复制</span>
          </NativeButton>
          <NativeButton className="native-action-button" type="button" onClick={result.onExport} disabled={!result.text}>
            <Download size={16} />
            <span>导出</span>
          </NativeButton>
        </div>
      </NativeInspectorSection>

      <RandomPoolStatusPanel {...pool} />
      <GenerationSettingsLayers
        basic={(
          <>
            <div className="generation-display-settings">
              <span>结果展示</span>
              {displayControls}
            </div>
            <GenerationPresetPanel {...preset} management={false} />
            <GenerationBasicsPanel {...basics} />
            <GenerationOptionsPanel {...options} />
          </>
        )}
        advanced={(
          <>
            <GenerationPresetPanel {...preset} />
            <RandomRulePanel {...rule} />
            <div className="generation-display-settings advanced">
              <span>展示与诊断</span>
              {displayControls}
              <NativeButton
                className={display.diagnosticsVisible ? 'native-action-button active' : 'native-action-button'}
                type="button"
                onClick={() => display.onDiagnosticsVisibleChange(!display.diagnosticsVisible)}
              >
                <Settings size={16} />
                <span>诊断信息</span>
              </NativeButton>
            </div>
            {displayConfig ? <DisplayConfigInspectorPanel {...displayConfig} /> : null}
            <MixedGroupsPanel {...mixedGroups} />
            <RandomStatsPanel {...stats} />
            <RandomSimulationPanel {...simulation} />
            <RandomFairnessAnalysisPanel {...fairness} />
          </>
        )}
      />
    </div>
  )
}
