import { Archive, GitCompare, Save, Trash2 } from 'lucide-react'
import type { BaziArchive } from '../calendar/archives'
import { pillarsKey } from '../calendar/pillars'
import type { FourPillars } from '../calendar/types'
import { NativeButton } from '../ui/NativeButton'
import { NativeTextField } from '../ui/NativeTextField'

type PillarKey = keyof FourPillars

const PILLAR_LABELS: Record<PillarKey, string> = {
  year: '年柱',
  month: '月柱',
  day: '日柱',
  hour: '时柱',
}

function archiveDate(archive: BaziArchive) {
  const { date } = archive.result.input
  return `${date.year}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`
}

function archivePlace(archive: BaziArchive) {
  return archive.result.input.birthplace?.name ?? archive.result.input.zoneId
}

function pillarValues(archive: BaziArchive, key: PillarKey) {
  return [...new Set(archive.result.candidates.map((candidate) => candidate.pillars[key].text))].join(' / ')
}

export function BaziArchivePanel({
  archiveName,
  archives,
  canSave,
  comparisonIds,
  onArchiveNameChange,
  onDelete,
  onOpen,
  onSave,
  onToggleComparison,
}: {
  archiveName: string
  archives: BaziArchive[]
  canSave: boolean
  comparisonIds: string[]
  onArchiveNameChange: (value: string) => void
  onDelete: (id: string) => void
  onOpen: (archive: BaziArchive) => void
  onSave: () => void
  onToggleComparison: (id: string) => void
}) {
  const compared = comparisonIds
    .map((id) => archives.find((archive) => archive.id === id))
    .filter((archive): archive is BaziArchive => Boolean(archive))
  const pillarKeys: PillarKey[] = ['year', 'month', 'day', 'hour']

  return (
    <section className="bazi-archive-panel" aria-labelledby="bazi-archive-title">
      <div className="bazi-section-heading">
        <h2 id="bazi-archive-title"><Archive size={18} /> 本机命盘档案</h2>
        <small>独立保存在当前设备，不进入素材与生成历史</small>
      </div>
      <div className="bazi-archive-save">
        <label className="bazi-field">
          <span>档案名称</span>
          <NativeTextField
            aria-label="档案名称"
            maxLength={80}
            placeholder="档案名称，例如：本人"
            value={archiveName}
            onChange={(event) => onArchiveNameChange(event.target.value)}
          />
        </label>
        <NativeButton disabled={!canSave} leadingIcon={<Save size={15} />} variant="secondary" onClick={onSave}>
          保存当前命盘
        </NativeButton>
      </div>

      {archives.length ? (
        <div className="bazi-archive-list">
          {archives.map((archive) => {
            const selected = comparisonIds.includes(archive.id)
            return (
              <article key={archive.id}>
                <NativeButton className="bazi-archive-main" type="button" onClick={() => onOpen(archive)}>
                  <strong>{archive.name}</strong>
                  <span>{archiveDate(archive)} · {archivePlace(archive)}</span>
                  <small>{archive.result.candidates.length} 组候选 · {pillarsKey(archive.result.candidates[0].pillars)}</small>
                </NativeButton>
                <NativeButton
                  aria-label={`${selected ? '取消比较' : '加入比较'} ${archive.name}`}
                  aria-pressed={selected}
                  className={selected ? 'bazi-archive-compare is-selected' : 'bazi-archive-compare'}
                  disabled={!selected && comparisonIds.length >= 4}
                  onClick={() => onToggleComparison(archive.id)}
                >
                  <GitCompare size={15} />
                </NativeButton>
                <NativeButton
                  aria-label={`删除档案 ${archive.name}`}
                  className="native-icon-button"
                  variant="danger"
                  onClick={() => onDelete(archive.id)}
                >
                  <Trash2 size={15} />
                </NativeButton>
              </article>
            )
          })}
        </div>
      ) : (
        <p className="bazi-archive-empty">尚未保存档案。生成命盘后可填写名称并保存，最多保留 50 份。</p>
      )}

      {compared.length >= 2 ? (
        <div className="bazi-comparison">
          <div className="bazi-section-heading">
            <h3>多档案比较</h3>
            <small>已选择 {compared.length} 份，最多 4 份</small>
          </div>
          <div className="bazi-comparison-scroll">
            <table>
              <thead>
                <tr><th>项目</th>{compared.map((archive) => <th key={archive.id}>{archive.name}</th>)}</tr>
              </thead>
              <tbody>
                <tr><th>公历日期</th>{compared.map((archive) => <td key={archive.id}>{archiveDate(archive)}</td>)}</tr>
                <tr><th>出生地点</th>{compared.map((archive) => <td key={archive.id}>{archivePlace(archive)}</td>)}</tr>
                {pillarKeys.map((key) => (
                  <tr key={key}><th>{PILLAR_LABELS[key]}</th>{compared.map((archive) => <td key={archive.id}>{pillarValues(archive, key)}</td>)}</tr>
                ))}
                <tr><th>规则集</th>{compared.map((archive) => <td key={archive.id}>{archive.result.rule.label}</td>)}</tr>
                <tr><th>候选数量</th>{compared.map((archive) => <td key={archive.id}>{archive.result.candidates.length} 组</td>)}</tr>
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </section>
  )
}