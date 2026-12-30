import { Fragment, useMemo, useRef, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { DialogPortal, NativeButton, NativeDialog, NativeSelectField, NativeTextArea, NativeTextField } from '../ui/native'
import {
  DEFAULT_MATERIAL_SERIES_OPTIONS,
  MATERIAL_SERIES_LIST_PRESETS,
  prepareMaterialSeries,
  type MaterialSeriesBatch,
  type MaterialSeriesBatchLimits,
  type MaterialSeriesOptions,
  type MaterialSeriesType,
} from './materialSeries'
import type { MaterialTextSaveResult } from './materialSaveResult'

export type MaterialSeriesSaveResult = MaterialTextSaveResult
export type MaterialSeriesDialogProps = {
  targetGroupId?: number
  targetGroupName: string
  autoDeduplicate: boolean
  busy: boolean
  onClose: () => void
  onFill: (text: string, mode: 'append' | 'replace') => void
  onSave?: (values: string[], groupId: number) => Promise<MaterialTextSaveResult>
  onUndo?: () => Promise<boolean>
  canUndo?: boolean
  limits?: Omit<MaterialSeriesBatchLimits, 'offset'>
  /** 临时录入只填入文本，参数与内容均不写入素材库或会话缓存。 */
  fillOnly?: boolean
}

const TYPE_OPTIONS: Array<{ value: MaterialSeriesType; label: string }> = [
  { value: 'number', label: '数字' },
  { value: 'letters', label: '字母' },
  { value: 'roman', label: '罗马数字' },
  { value: 'chinese', label: '中文数字' },
  { value: 'radix', label: '进制数字' },
  { value: 'list', label: '自定义列表' },
  { value: 'date', label: '日期' },
]
// 仅记住本次页面会话的参数，游标与保存结果不跨弹窗复用，也不把大整数送入 JSON。
let sessionOptions: MaterialSeriesOptions = { ...DEFAULT_MATERIAL_SERIES_OPTIONS }

function messageFrom(error: unknown) {
  return error instanceof Error ? error.message : '暂时无法处理，请保留参数后重试。'
}

function formatCount(value: string) {
  return value.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** 保留精确条数；分组间允许换行，避免千位大整数撑出弹窗网格。 */
function exactCount(value: string) {
  return formatCount(value).split(',').map((part, index) => <Fragment key={index}>{index ? <>,<wbr /></> : null}{part}</Fragment>)
}

function localDate() {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function listCount(value: string) {
  return value.trim() ? value.trim().split(/\r\n|\r|\n/).length : 1
}

/** 参数预览只取首尾少量值；完整有界数组仅在用户明确生成时创建。 */
export function MaterialSeriesDialog({ targetGroupId, targetGroupName, autoDeduplicate, busy, onClose, onFill, onSave, onUndo, canUndo = false, limits, fillOnly = false }: MaterialSeriesDialogProps) {
  const [target] = useState(() => ({ id: targetGroupId, name: targetGroupName }))
  const [options, setOptions] = useState<MaterialSeriesOptions>(() => ({ ...(fillOnly ? DEFAULT_MATERIAL_SERIES_OPTIONS : sessionOptions) }))
  const [batch, setBatch] = useState<MaterialSeriesBatch | null>(null)
  const [result, setResult] = useState<MaterialTextSaveResult | null>(null)
  const [fillMode, setFillMode] = useState<'append' | 'replace'>('append')
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const submitting = useRef(false)
  const locked = busy || pending
  const consumed = Boolean(result && result.status !== 'failed')
  const plan = useMemo(() => {
    try { return { series: prepareMaterialSeries(options, limits), error: '' } }
    catch (error) { return { series: null, error: messageFrom(error) } }
  }, [options, limits])

  function edit(patch: Partial<MaterialSeriesOptions>) {
    const next = { ...options, ...patch }
    if (!fillOnly) sessionOptions = next
    setOptions(next)
    setBatch(null)
    setResult(null)
    setMessage('')
  }

  function changeType(type: MaterialSeriesType) {
    const start = type === 'letters' ? 'a' : type === 'date' ? localDate() : type === 'radix' ? '0' : '1'
    const count = type === 'list' ? String(listCount(options.listValues)) : type === 'letters' ? '26' : type === 'roman' ? '20' : '100'
    const end = type === 'list' ? count : type === 'letters' ? 'z' : type === 'date' ? start : type === 'roman' ? '20' : '100'
    edit({ type, start, end, count, step: '1', direction: 'asc', padWidth: '0' })
  }

  function editList(listValues: string) {
    // 默认全列表随内容增减；用户手动选择了子范围、方向或步长时保留其设置。
    const previousCount = String(listCount(options.listValues))
    const wholeList = options.start === '1' && options.direction === 'asc' && options.step === '1'
      && (options.mode === 'range' ? options.end === previousCount : options.count === previousCount)
    const count = String(listCount(listValues))
    edit({ listValues, ...(wholeList ? { end: count, count } : {}) })
  }

  function generate(offset = '0') {
    if (!plan.series || locked) return
    try {
      const nextBatch = plan.series.getBatch({ ...limits, offset })
      // 临时填入没有保存后的续批步骤，超出本次容量时不接受残缺序列。
      if (fillOnly && nextBatch.hasMore) throw new Error('临时序列超出本次可填入容量，请减少范围、数量或单条文本后重试')
      setBatch(nextBatch)
      setResult(null)
      setMessage('')
    } catch (error) { if (fillOnly) setBatch(null); setMessage(messageFrom(error)) }
  }

  function fill() {
    if (!batch || consumed || locked || submitting.current) return
    try {
      onFill(batch.values.join('\n'), fillMode)
      onClose()
    } catch (error) { setMessage(messageFrom(error)) }
  }

  async function save() {
    if (!onSave || target.id == null || fillOnly || !batch || consumed || locked || submitting.current) return
    // 捕获预览与目标，快速重复点击和等待中的外部变化都不能改变本次写入。
    const values = batch.values.slice()
    submitting.current = true
    setPending(true)
    setMessage('')
    try { setResult(await onSave(values, target.id)) }
    catch (error) { setResult(null); setMessage(messageFrom(error)) }
    finally { submitting.current = false; setPending(false) }
  }

  async function undo() {
    if (!onUndo || !canUndo || locked || submitting.current) return
    submitting.current = true
    setPending(true)
    setMessage('')
    try {
      if (await onUndo()) { setResult(null); setMessage('已撤回最近一次保存，可重新保存当前预览。') }
      else setMessage('未能完成撤回，请重试。当前预览仍保留。')
    } catch (error) { setMessage(messageFrom(error)) }
    finally { submitting.current = false; setPending(false) }
  }

  const ordinal = options.type === 'list' ? '列表位置' : options.type === 'date' ? '日期' : options.type === 'letters' ? '字母或序号' : '数值'
  // 数学计划仍随参数计算，但只有明确生成后才展示本批内容。
  const preview = batch?.preview ?? []
  const total = batch?.totalCount ?? plan.series?.totalCount
  const formatSupportsPadding = options.type === 'number' || options.type === 'radix'
  // 同一序列工作流按真实阶段选用设计尺寸，结果页不丢弃预览与撤回回执。
  const dialogState = consumed ? result?.status === 'queued' ? 'queued' : 'saved' : plan.error ? 'invalid' : batch ? 'preview' : 'form'
  const resultStatus = result?.status === 'queued' ? '当前预览待同步。' : result?.status === 'saved' ? '当前预览已保存。' : result?.status === 'empty' ? '当前预览已处理，无新增素材。' : ''

  return (
    <DialogPortal>
      <NativeDialog
        className="material-series-dialog"
        label="生成序列"
        title="生成序列"
        eyebrow={dialogState === 'form' || dialogState === 'preview' ? '添加素材' : undefined}
        aria-description={fillOnly ? '生成临时序列，预览后填入输入框。关闭简单生成界面后清空。' : `目标素材库：${target.name}。先查看预览，再填入文本或直接保存。`}
        data-series-state={dialogState}
        onClose={locked ? undefined : onClose}
        aria-busy={locked}
        data-dialog-busy={locked ? 'true' : undefined}
        footer={consumed ? <NativeButton className="native-action-button primary" variant="primary" disabled={locked} onClick={onClose}>关闭</NativeButton> : <>
          <NativeButton className="native-action-button" disabled={locked} onClick={onClose}>取消</NativeButton>
          <div className="button-row">
            {!plan.error ? <NativeButton className="native-action-button" disabled={locked || !batch || consumed} onClick={fill}>{fillMode === 'replace' ? '替换输入框文本' : '追加至输入框'}</NativeButton> : null}
            {!fillOnly ? <NativeButton className="native-action-button primary" busy={pending} disabled={locked || !batch || consumed} onClick={() => void save()}>{batch ? `保存 ${formatCount(String(batch.batchCount))} 条素材` : '保存素材'}</NativeButton> : null}
          </div>
        </>}
      >
        <div className="system-settings-primary">
          {consumed && result ? <section className="material-series-result" aria-label="序列保存结果">
            <p className="material-series-notice" role="status">{resultStatus}{result.status === 'queued' ? '联网后会继续同步，可继续生成；本窗口不提供离线队列撤回。' : ''}</p>
            <div className="material-series-result-count">
              <small>{result.status === 'queued' ? '本次待同步' : '本次已保存'}{' '}</small>
              <strong>{formatCount(String(result.status === 'queued' ? Math.max(0, (batch?.batchCount ?? 0) - result.skippedCount) : result.savedCount))} 条</strong>
              <small>跳过 {formatCount(String(result.skippedCount))} 条</small>
            </div>
            <div className="button-row">
              {result.status === 'saved' && result.savedCount > 0 && onUndo ? <NativeButton className="native-action-button" disabled={locked || !canUndo} onClick={() => void undo()}>撤回保存</NativeButton> : null}
              {batch?.hasMore ? <NativeButton className="native-action-button" leadingIcon={<ArrowRight size={16} />} disabled={locked} onClick={() => generate(batch.nextOffset)}>继续生成下一批</NativeButton> : null}
              <details className="material-series-more"><summary>更多操作</summary><NativeButton className="native-action-button" disabled={locked} onClick={() => { setResult(null); setBatch(null) }}>调整序列参数</NativeButton>{result.message ? <small>{result.message}</small> : null}</details>
            </div>
            {result.status !== 'queued' ? <p className="material-series-notice">仅“填入输入框”会更改手工文本；直接保存不改动输入框。</p> : null}
          </section> : <>

          <section className="system-settings-card material-series-parameters" aria-label="序列参数">
            {plan.error ? <details className="material-series-advanced"><summary>更多参数</summary></details> : null}
            <div className="form-grid experience-settings-grid">
              <NativeSelectField label="序列类型" value={options.type} options={TYPE_OPTIONS} disabled={locked} onChange={changeType} />
              <NativeSelectField className="material-series-secondary-parameter" label="生成方式" value={options.mode} options={[{ value: 'range', label: '起止范围' }, { value: 'count', label: '指定数量' }]} disabled={locked} onChange={(mode) => edit({ mode })} />
              <label><span>起始{ordinal}</span><NativeTextField lang={options.type === 'date' ? 'zh-CN' : undefined} type={options.type === 'date' ? 'date' : 'text'} value={options.start} disabled={locked} onChange={(event) => edit({ start: event.target.value })} /></label>
              {options.mode === 'range'
                ? <label><span>结束{ordinal}（范围界限）</span><NativeTextField lang={options.type === 'date' ? 'zh-CN' : undefined} type={options.type === 'date' ? 'date' : 'text'} value={options.end} disabled={locked} onChange={(event) => edit({ end: event.target.value })} /></label>
                : <label><span>生成数量</span><NativeTextField value={options.count} inputMode="numeric" disabled={locked} onChange={(event) => edit({ count: event.target.value })} /></label>}
              <label className="material-series-secondary-parameter"><span>步长（正数）</span><NativeTextField value={options.step} inputMode="numeric" disabled={locked} onChange={(event) => edit({ step: event.target.value })} /></label>
              <NativeSelectField className="material-series-secondary-parameter" label="方向" value={options.direction} options={[{ value: 'asc', label: '递增' }, { value: 'desc', label: '递减' }]} disabled={locked} onChange={(direction) => edit({ direction })} />
              {options.type === 'letters' ? <NativeSelectField className="material-series-secondary-parameter" label="字母编号" value={options.letterMode} options={[{ value: 'single', label: '单个字母（a–z）' }, { value: 'continuous', label: '连续编号（z、aa、ab）' }]} disabled={locked} onChange={(letterMode) => edit({ letterMode })} /> : null}
              {options.type === 'roman' ? <NativeSelectField className="material-series-secondary-parameter" label="罗马数字形式" value={options.romanStyle} options={[{ value: 'latin', label: '字母形式（IV）' }, { value: 'unicode', label: '罗马字符（Ⅳ）' }]} disabled={locked} onChange={(romanStyle) => edit({ romanStyle })} /> : null}
              {options.type === 'chinese' ? <NativeSelectField className="material-series-secondary-parameter" label="中文数字形式" value={options.chineseStyle} options={[{ value: 'ordinary', label: '普通（一、二、三）' }, { value: 'financial', label: '大写（壹、贰、叁）' }]} disabled={locked} onChange={(chineseStyle) => edit({ chineseStyle })} /> : null}
              {options.type === 'radix' ? <NativeSelectField className="material-series-secondary-parameter" label="进制" value={String(options.radix)} options={[{ value: '2', label: '二进制' }, { value: '8', label: '八进制' }, { value: '16', label: '十六进制' }]} disabled={locked} onChange={(radix) => edit({ radix: Number(radix) as 2 | 8 | 16 })} /> : null}
              {options.type === 'date' ? <NativeSelectField className="material-series-secondary-parameter" label="日期步长单位" value={options.dateUnit} options={[{ value: 'day', label: '天' }, { value: 'week', label: '周' }, { value: 'month', label: '月' }, { value: 'year', label: '年' }]} disabled={locked} onChange={(dateUnit) => edit({ dateUnit })} /> : null}
            </div>
            {options.type === 'list' ? <>
              <NativeSelectField label="替换列表为预设" value="" options={[{ value: '', label: '选择预设，或在下方自行填写' }, ...MATERIAL_SERIES_LIST_PRESETS.map((preset) => ({ value: preset.id, label: preset.label }))]} disabled={locked} onChange={(id) => {
                const preset = MATERIAL_SERIES_LIST_PRESETS.find((entry) => entry.id === id)
                if (preset) {
                  const count = String(preset.values.split('\n').filter((line) => line.trim()).length)
                  edit({ listValues: preset.values, mode: 'range', direction: 'asc', start: '1', end: count, count, step: '1' })
                }
              }} />
              <label><span>列表内容（每行一项）</span><NativeTextArea value={options.listValues} rows={4} disabled={locked} onChange={(event) => editList(event.target.value)} /></label>
            </> : null}
            {options.type === 'roman' ? <small>起止输入十进制序号，支持 1 至 3999。</small> : null}
            {options.type === 'chinese' && options.chineseStyle === 'financial' ? <small>大写数字用于序号，不作金额格式。</small> : null}
          </section>
          {plan.error ? <p className="material-series-notice" role="alert">{plan.error}</p> : null}
          <section className="system-settings-card material-series-format">
            <details open={!batch && !plan.error}>
              <summary>格式设置：前后缀、补零</summary>
              <details className="material-series-format-example"><summary>展开示例</summary><small>{total ? <>整个序列共 {exactCount(total)} 条。{plan.series?.preview[0]}</> : '填写有效参数后可查看示例。'}</small></details>
              <div className="form-grid experience-settings-grid">
                <label><span>前缀</span><NativeTextField value={options.prefix} disabled={locked} onChange={(event) => edit({ prefix: event.target.value })} /></label>
                <label><span>后缀</span><NativeTextField value={options.suffix} disabled={locked} onChange={(event) => edit({ suffix: event.target.value })} /></label>
                <label><span>补零位数（0 表示不补零）</span><NativeTextField value={options.padWidth} inputMode="numeric" disabled={locked} readOnly={!formatSupportsPadding} aria-description={formatSupportsPadding ? undefined : '此序列类型不使用补零。'} onChange={(event) => edit({ padWidth: event.target.value })} /></label>
                {['letters', 'roman', 'radix'].includes(options.type) ? <details className="material-series-case-options"><summary>更多格式</summary><NativeSelectField label="大小写" value={options.case} options={[{ value: 'lower', label: '小写' }, { value: 'upper', label: '大写' }]} disabled={locked} onChange={(letterCase) => edit({ case: letterCase })} /></details> : null}
              </div>
            </details>
          </section>
          <section className="system-settings-card" aria-label="序列预览">
            <div className="system-settings-card-head"><strong>{batch ? '本次预览' : '首尾预览'}</strong><small>{batch && total ? <>整个序列共 {exactCount(total)} 条。本次 {formatCount(String(batch.batchCount))} 条{batch.hasMore ? '，可继续生成下一批。' : '，已覆盖剩余序列。'}</> : '生成预览后确认本次数量。'}</small></div>
            {preview.length ? <><small>仅展示首尾 {preview.length} 项，{fillOnly ? '填入' : '保存与填入'}使用完整的本次内容。</small><NativeTextArea aria-label="序列预览内容" value={preview.join('\n')} readOnly rows={Math.min(6, preview.length)} /></> : null}
            <div className="button-row">
              <NativeButton className="native-action-button" disabled={locked || !plan.series || Boolean(batch)} onClick={() => generate()}>生成预览</NativeButton>
            </div>
            <small role="status" aria-live="polite">{pending ? '正在处理，请稍候。' : message || [resultStatus, result?.message].filter(Boolean).join(' ') || (batch ? fillOnly ? '预览已生成，可填入临时输入框。' : '预览已生成，尚未保存。' : '')}{result?.status === 'queued' ? ' 联网后会继续同步，可继续生成；本窗口不提供离线队列撤回。' : ''}</small>
            {result && result.status !== 'failed' ? <small>{result.status === 'queued' ? `本次待同步 ${formatCount(String(Math.max(0, (batch?.batchCount ?? 0) - result.skippedCount)))} 条` : `本次已保存 ${formatCount(String(result.savedCount))} 条`}，跳过 {formatCount(String(result.skippedCount))} 条。</small> : null}
          </section>
          <section className="system-settings-card material-series-fill-mode">
            <NativeSelectField label="填入文本方式" value={fillMode} options={[{ value: 'append', label: '追加，保留原有文本' }, { value: 'replace', label: '替换原有文本' }]} disabled={locked} onChange={setFillMode} />
            <small>{fillOnly ? '序列只填入临时输入框，关闭简单生成界面后清空。' : <>仅“填入输入框”会更改手工文本；直接保存不改动输入框。{autoDeduplicate ? '保存时沿用自动去重。' : '保存时保留重复内容。'}</>}</small>
          </section>
          </>}
        </div>
      </NativeDialog>
    </DialogPortal>
  )
}