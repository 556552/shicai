import type { DisplayItem } from './displayEngine'

// 诊断详情独立于结果编排，卡片与全屏共用同一组真实解析信息。
export function DisplayDiagnosticsPanel({ display }: { display: DisplayItem }) {
  return (
    <details className="display-diagnostics">
      <summary>展示诊断</summary>
      <dl>
        <div><dt>kind</dt><dd>{display.kind}</dd></div>
        <div><dt>mode</dt><dd>{display.preferredMode}</dd></div>
        <div><dt>score</dt><dd>{display.quality.score}</dd></div>
        <div><dt>risk</dt><dd>{display.riskFlags.join(', ') || 'none'}</dd></div>
        <div><dt>algo</dt><dd>{display.diagnostics.algorithmVersion}</dd></div>
      </dl>
      <ul>
        {display.rules.map(
          (rule) => (
          <li key={rule.id}>
            <strong>{rule.label}</strong>
            <span>{rule.reason}</span>
          </li>
        ))}
      </ul>
    </details>
  )
}