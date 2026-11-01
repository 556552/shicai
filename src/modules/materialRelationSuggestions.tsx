import './materialRelationsStyleLoader'
import '../styles/apple-material-relation-suggestions.css'
import { useEffect, useRef, useState } from 'react'
import { DialogPortal, NativeButton, NativeDialog, NativeEmptyState, NativeSelectField, NativeTextArea } from '../ui/native'
import { scrollableKeyDown } from '../ui/scrollableKeyboard'
import type { MaterialGroup } from './appSupport'
import { useMaterialRelationBackend } from './backendHooks'
import { materialRelationErrorText, nodeLabel, relationRequestId } from './materialRelationErrors'
import type { MaterialGraphNode, MaterialRelationSuggestions as SuggestionsResult, MaterialRelationType } from './materialRelations'

type SuggestionsProps = {
  itemId: number
  groups: Array<Pick<MaterialGroup, 'id' | 'name'>>
  types: MaterialRelationType[]
  onOpen: (node: MaterialGraphNode) => void
  onSaved: () => void | Promise<unknown>
  onManageTypes?: () => void
}

export function MaterialRelationSuggestions(props: SuggestionsProps) {
  // 切换素材时销毁候选和待确认表单，迟到的读取或保存结果不会串到另一条资料。
  return <SuggestionsContent key={props.itemId} {...props} />
}

function SuggestionsContent({ itemId, groups, types, onOpen, onSaved, onManageTypes }: SuggestionsProps) {
  const backend = useMaterialRelationBackend()
  const [groupId, setGroupId] = useState('')
  const [generation, setGeneration] = useState(0)
  const [result, setResult] = useState<SuggestionsResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [skipped, setSkipped] = useState<number[]>([])
  const [pending, setPending] = useState<MaterialGraphNode | null>(null)
  const [typeKey, setTypeKey] = useState('')
  const [direction, setDirection] = useState<'outgoing' | 'incoming'>('outgoing')
  const [context, setContext] = useState('')
  const [saveError, setSaveError] = useState('')
  const [saving, setSaving] = useState(false)
  const saveLock = useRef(false)
  const mounted = useRef(true)
  const attempt = useRef<{ key: string; requestId: string } | null>(null)
  const enabledTypes = types.filter((type) => type.enabled)
  const selectedType = enabledTypes.find((type) => type.key === typeKey)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(() => {
      setLoading(true)
      setError('')
      void backend.loadSuggestions(itemId, groupId ? Number(groupId) : null).then((next) => {
        if (!cancelled) setResult(next)
      }).catch((reason) => {
        if (!cancelled) { setResult(null); setError(materialRelationErrorText(reason)) }
      }).finally(() => { if (!cancelled) setLoading(false) })
    }, 0)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [backend, itemId, groupId, generation])

  function refresh() {
    setResult(null)
    setSkipped([])
    setLoading(true)
    setGeneration((value) => value + 1)
  }

  function selectCandidate(node: MaterialGraphNode) {
    setPending(node)
    setTypeKey('')
    setDirection('outgoing')
    setContext('')
    setSaveError('')
    attempt.current = null
  }

  async function confirm() {
    if (!pending || !selectedType || saveLock.current) return
    saveLock.current = true
    setSaving(true)
    setSaveError('')
    const payload = {
      sourceItemId: selectedType.symmetric || direction === 'outgoing' ? itemId : pending.id,
      targetItemId: selectedType.symmetric || direction === 'outgoing' ? pending.id : itemId,
      typeKey: selectedType.key,
      context: context.trim(),
    }
    // 网络失败后重试相同内容沿用请求 ID；修改类型、方向或说明才产生新请求。
    const key = JSON.stringify(payload)
    if (attempt.current?.key !== key) attempt.current = { key, requestId: relationRequestId() }
    try {
      await backend.saveRelation({ ...payload, requestId: attempt.current.requestId })
      if (!mounted.current) return
      setResult((current) => current ? {
        ...current,
        sourceIsolated: false,
        suggestions: current.suggestions.filter((suggestion) => suggestion.item.id !== pending.id),
      } : current)
      setPending(null)
      setNotice('关系已建立，可在链接和图谱视图中查看。')
      setGeneration((value) => value + 1)
      try { await onSaved() } catch (reason) {
        if (mounted.current) setNotice(`关系已建立，但视图刷新失败，请重试刷新：${materialRelationErrorText(reason)}`)
      }
    } catch (reason) {
      if (mounted.current) setSaveError(materialRelationErrorText(reason))
    } finally {
      saveLock.current = false
      if (mounted.current) setSaving(false)
    }
  }

  const suggestions = result?.suggestions.filter((suggestion) => !skipped.includes(suggestion.item.id)) ?? []
  return (
    <section className="material-relation-suggestions material-graph-stack" aria-label="素材关联建议" aria-busy={loading}>
      <p>根据标题、正文和标签寻找内容联系。推荐理由仅供参考，请核对资料后选择合适的关系。</p>
      <div className="material-relation-filters">
        <NativeSelectField label="推荐范围" value={groupId} disabled={saving} onChange={(value) => {
          setGroupId(value); setResult(null); setPending(null); setSkipped([]); setLoading(true); setNotice('')
        }} options={[{ value: '', label: '全部素材库' }, ...groups.map((group) => ({ value: `${group.id}`, label: group.name }))]} />
        <div className="button-row"><NativeButton className="native-action-button" disabled={loading || saving} onClick={refresh}>刷新建议</NativeButton></div>
      </div>
      {notice ? <p role="status">{notice}</p> : null}
      {error ? <div className="material-relations-notice" role="alert">{error}<NativeButton onClick={refresh}>重试</NativeButton></div> : null}
      {loading ? <NativeEmptyState title="正在分析可关联资料..." /> : result ? <>
        {result.sourceIsolated ? <p className="material-relations-notice">这是一条孤立资料：尚未与其他有效资料建立关系。</p> : null}
        <small>本次分析 {result.candidateCount} 条候选。{result.limited ? '候选数量达到分析上限，可缩小推荐范围后再试。' : ''}刷新可重新显示本次跳过的建议。</small>
        {suggestions.length ? <div className="material-graph-stack">
          {suggestions.map(({ item, reasons }) => <article className="material-relation-suggestion material-relation-filters" key={item.id}>
            <strong>{nodeLabel(item)}</strong>
            <small>{item.groupName} · #{item.id}</small>
            {/* 限高预览也要支持键盘阅读，嵌套操作继续沿用原生按键行为。 */}
            {item.valuePreview ? <p className="material-relation-suggestion-preview" tabIndex={0} onKeyDown={scrollableKeyDown}>{item.valuePreview}</p> : null}
            <ul aria-label="推荐理由">{reasons.map((reason, index) => <li key={`${index}-${reason}`}>{reason}</li>)}</ul>
            <div className="button-row">
              <NativeButton className="native-action-button primary" disabled={saving || !enabledTypes.length} onClick={() => selectCandidate(item)}>选择关系</NativeButton>
              <NativeButton className="native-action-button" disabled={saving} onClick={() => onOpen(item)}>打开素材</NativeButton>
              <NativeButton className="native-action-button" disabled={saving} onClick={() => setSkipped((current) => [...current, item.id])}>本次跳过</NativeButton>
            </div>
          </article>)}
        </div> : <NativeEmptyState title="暂无可关联建议" description={skipped.length ? '本次建议已处理或跳过，可刷新重新查看。' : '尚未找到足够的内容联系，可补充标题、正文或标签，也可手动建立关系。'} />}
        {!enabledTypes.length ? <div className="material-relations-notice">请先配置可用的关系类型。{onManageTypes ? <NativeButton onClick={onManageTypes}>关系类型设置</NativeButton> : null}</div> : null}
      </> : null}
      {pending ? <DialogPortal><NativeDialog
        className="confirm-dialog material-relation-suggestion"
        data-dialog-busy={saving}
        label="确认素材关系"
        title="确认素材关系"
        description="请核对关系类型和方向，确认后才会建立关联。"
        onClose={saving ? undefined : () => setPending(null)}
        footer={<>
          <NativeButton disabled={saving} onClick={() => setPending(null)}>取消</NativeButton>
          <NativeButton variant="primary" busy={saving} disabled={!selectedType} onClick={confirm}>确认建立关系</NativeButton>
        </>}
      >
        <div className="material-relation-filters">
          <p>当前素材 #{itemId} 与 {nodeLabel(pending)}（#{pending.id}）</p>
          <NativeSelectField label="关系类型" value={typeKey} disabled={saving} onChange={setTypeKey} options={[
            { value: '', label: '请选择关系类型' },
            ...enabledTypes.map((type) => ({ value: type.key, label: type.symmetric ? `${type.forwardName}（双向）` : `${type.forwardName} / ${type.reverseName}` })),
          ]} />
          {!selectedType?.symmetric ? <NativeSelectField label="关系方向" value={direction} disabled={saving} onChange={setDirection} options={[
            { value: 'outgoing', label: '当前素材 → 推荐资料' },
            { value: 'incoming', label: '推荐资料 → 当前素材' },
          ]} /> : null}
          {selectedType ? <p>{selectedType.symmetric ? `两条资料互为「${selectedType.forwardName}」` : direction === 'outgoing'
            ? `当前素材「${selectedType.forwardName}」推荐资料；推荐资料「${selectedType.reverseName}」当前素材。`
            : `推荐资料「${selectedType.forwardName}」当前素材；当前素材「${selectedType.reverseName}」推荐资料。`}</p> : null}
          <label className="material-relation-context"><span>关系说明</span><NativeTextArea value={context} maxLength={1000} disabled={saving} placeholder="可选：记录建立这条关系的原因" onChange={(event) => setContext(event.target.value)} /></label>
          {saveError ? <p role="alert">{saveError}</p> : null}
        </div>
      </NativeDialog></DialogPortal> : null}
    </section>
  )
}