import { useEffect, useRef, useState } from 'react'
import { NativeButton, NativeCheckbox, NativeMenu, NativeTextArea, NativeTextField } from '../ui/native'
import { BackendResponseError } from '../backend'
import { useReliableRandomBackend } from './backendHooks'
import { errorMessage } from './appSupport'
import { parseReliableCandidates, parseReliableCapacities, parseReliableTargetKeys, reliableRequestStore,
  type ReliableDraw, type ReliableDrawSummary, type ReliableInput, type ReliableSession, type ReliableSessionSummary } from './reliableRandomClient'

const message = (error: unknown) => errorMessage(error)
const definitiveFailure = (error: unknown) => error instanceof BackendResponseError && ['RELIABLE_RANDOM_REJECTED', 'RELIABLE_RANDOM_CONFLICT'].includes(error.code)

/** 会话配置冻结后只执行服务端事务；请求重试及历史重演各自保持独立身份。 */
export function ReliableRandomPanel() {
  const backend = useReliableRandomBackend()
  const [saved] = useState(() => {
    try { return { input: reliableRequestStore().pendingCreate()?.input, error: '' } }
    catch (failure) { return { input: undefined, error: message(failure) } }
  })
  const [sessions, setSessions] = useState<ReliableSessionSummary[]>([])
  const [moreSessions, setMoreSessions] = useState(false)
  const [session, setSession] = useState<ReliableSession | null>(null)
  const [draws, setDraws] = useState<ReliableDrawSummary[]>([])
  const [moreDraws, setMoreDraws] = useState(false)
  const [result, setResult] = useState<ReliableDraw | null>(null)
  const [showConfig, setShowConfig] = useState(false)
  const [showResultDetails, setShowResultDetails] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState(saved.error)
  const [busy, setBusy] = useState(false)
  const [pendingCreate, setPendingCreate] = useState(Boolean(saved.input))
  const [pendingDraw, setPendingDraw] = useState(false)
  const [name, setName] = useState(saved.input?.name ?? '')
  const [candidateText, setCandidateText] = useState(() => saved.input ? JSON.stringify(saved.input.candidates, null, 2) : '')
  const [format, setFormat] = useState<'lines' | 'json'>(saved.input ? 'json' : 'lines')
  const [count, setCount] = useState(String(saved.input?.count ?? 1))
  const [allowRepeat, setAllowRepeat] = useState(saved.input?.allowRepeat ?? false)
  const [keyMode, setKeyMode] = useState<'id' | 'uniqueKey'>(saved.input?.keyMode ?? 'uniqueKey')
  const [maxWins, setMaxWins] = useState(String(saved.input?.maxWinsPerKey ?? 1))
  const [capacities, setCapacities] = useState(() => saved.input?.capacities ? JSON.stringify(saved.input.capacities) : '')
  const [guarantee, setGuarantee] = useState(saved.input?.guarantee.enabled ?? false)
  const [afterMisses, setAfterMisses] = useState(String(saved.input?.guarantee.afterMisses ?? 10))
  const [targetKeys, setTargetKeys] = useState(() => saved.input ? JSON.stringify(saved.input.guarantee.targetKeys) : '')
  const active = useRef(true)
  const inFlight = useRef(false)

  useEffect(() => {
    active.current = true
    void backend.list().then(page => {
      if (active.current) { setSessions(page.items); setMoreSessions(page.hasMore) }
    }).catch(failure => { if (active.current) setError(message(failure)) })
    return () => { active.current = false }
  }, [backend])

  async function action(work: () => Promise<void>) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true); setError(''); setNotice('')
    try { await work() } catch (failure) { if (active.current) setError(message(failure)) }
    finally { inFlight.current = false; if (active.current) setBusy(false) }
  }

  async function refreshSessions(older = false) {
    const page = await backend.list(older ? { beforeId: sessions.at(-1)?.id } : {})
    if (active.current) { setSessions(page.items); setMoreSessions(page.hasMore) }
  }

  async function openSession(id: number) {
    const [loaded, history] = await Promise.all([backend.get(id), backend.history(id)])
    if (!active.current) return
    setSession(loaded); setDraws(history.items); setMoreDraws(history.hasMore); setResult(null); setShowConfig(false); setShowResultDetails(false)
    setPendingDraw(Boolean(reliableRequestStore().pendingDraw(id)))
  }

  function input(): ReliableInput {
    const integer = (value: string, label: string, minimum: number) => {
      const number = Number(value)
      if (!value.trim() || !Number.isSafeInteger(number) || number < minimum) throw new Error(`${label}必须是${minimum ? '正' : '非负'}整数`)
      return number
    }
    if (!name.trim()) throw new Error('请填写抽奖名称')
    return { name: name.trim(), candidates: parseReliableCandidates(candidateText, format), count: integer(count, '每轮数量', 1), allowRepeat, keyMode,
      maxWinsPerKey: integer(maxWins, '每个身份总命中上限', 0), capacities: parseReliableCapacities(capacities),
      guarantee: { enabled: guarantee, afterMisses: guarantee ? integer(afterMisses, '必中轮数', 1) : 10, targetKeys: guarantee ? parseReliableTargetKeys(targetKeys) : [] } }
  }

  async function createSession() {
    const requests = reliableRequestStore()
    const request = requests.pendingCreate() ?? requests.create(input())
    setPendingCreate(true)
    let created: ReliableSession
    try { created = await backend.create(request) } catch (failure) {
      if (definitiveFailure(failure)) { requests.completeCreate(request.requestId); if (active.current) setPendingCreate(false) }
      throw failure
    }
    requests.completeCreate(request.requestId)
    if (!active.current) return
    setPendingCreate(false); setSession(created); setDraws([]); setMoreDraws(false); setPendingDraw(false); setResult(null)
    setSessions(current => [created, ...current.filter(item => item.id !== created.id)].slice(0, 50))
    setNotice('会话已创建，候选和规则已固定')
  }

  async function draw() {
    if (!session) return
    const requests = reliableRequestStore()
    const requestId = requests.draw(session.id)
    setPendingDraw(true)
    let drawn: ReliableDraw
    try { drawn = await backend.draw(session.id, requestId) } catch (failure) {
      if (definitiveFailure(failure)) { requests.completeDraw(session.id, requestId); if (active.current) setPendingDraw(false) }
      throw failure
    }
    requests.completeDraw(session.id, requestId)
    if (!active.current) return
    setPendingDraw(false)
    setSession(current => current?.id === session.id ? { ...current, round: Math.max(current.round, drawn.round) } : current)
    setResult(drawn); setShowResultDetails(false)
    setNotice(`第 ${drawn.round} 轮已保存${drawn.guaranteed ? '，已执行强制必中' : ''}`)
    // 成功结果独立显示；刷新摘要从最新页开始，避免跨页拼接漏掉并发轮次。
    const history = await backend.history(session.id)
    if (!active.current) return
    setDraws(history.items); setMoreDraws(history.hasMore)
  }

  async function historyMore() {
    if (!session) return
    const page = await backend.history(session.id, { beforeId: draws.at(-1)?.id })
    if (active.current) { setDraws(page.items); setMoreDraws(page.hasMore) }
  }

  async function replay(id: number) {
    const result = await backend.replay(id)
    if (!result.verified) throw new Error('历史重演未通过一致性校验')
    if (active.current) {
      setResult(result.draw); setShowResultDetails(false)
      setNotice(`第 ${result.draw.round} 轮重演一致，当前轮次和剩余名额未改变。`)
    }
  }

  return <section className="random-diagnostic-panel" aria-label="严格抽奖与历史重演">
    <p>同一会话共享命中名额；候选和规则创建后固定。每轮结果保存成功后才显示。</p>
    {error ? <p role="alert">{error}</p> : null}
    {notice ? <p role="status">{notice}</p> : null}
    <div className="button-row"><NativeButton disabled={busy} onClick={() => action(() => refreshSessions())}>刷新抽奖会话</NativeButton>
      {moreSessions ? <NativeButton disabled={busy} onClick={() => action(() => refreshSessions(true))}>更多会话</NativeButton> : null}</div>
    <label><span>选择抽奖会话</span><NativeMenu disabled={busy} value={session?.id ?? ''} onChange={event => {
      const id = Number(event.target.value)
      if (id) void action(() => openSession(id))
      else { setSession(null); setDraws([]); setResult(null); setPendingDraw(false); setError(''); setNotice('') }
    }}><option value="">新建会话</option>{session && !sessions.some(item => item.id === session.id) ? <option value={session.id}>{session.name}</option> : null}{sessions.map(item => <option key={item.id} value={item.id}>{item.name}{item.closed ? '（已关闭）' : ''}</option>)}</NativeMenu></label>
    {!session ? <div className="rule-panel">
      {pendingCreate ? <p>上次创建尚未确认，重试会继续同一次创建。</p> : null}
      <fieldset className="form-grid" disabled={busy || pendingCreate}>
        <label><span>抽奖名称</span><NativeTextField value={name} onChange={event => setName(event.target.value)} maxLength={240} /></label>
        <label><span>候选格式</span><NativeMenu value={format} onChange={event => setFormat(event.target.value as 'lines' | 'json')}><option value="lines">每行一个候选</option><option value="json">JSON 候选数组</option></NativeMenu></label>
        <label><span>候选名单</span><NativeTextArea rows={5} value={candidateText} onChange={event => setCandidateText(event.target.value)} placeholder={format === 'lines' ? '张三\n李四\n王五' : '[{"id":"1","value":"奖项 A","weight":1,"uniqueKey":"a"}]'} /></label>
        <small>普通名单按非空行从 1 编号；JSON 可指定编号、唯一键、权重和附加数据 item。</small>
        <label><span>每轮数量</span><NativeTextField type="number" min={1} value={count} onChange={event => setCount(event.target.value)} /></label>
        <NativeCheckbox label="允许同一轮重复命中" checked={allowRepeat} onChange={event => setAllowRepeat(event.target.checked)} />
        <label><span>名额身份</span><NativeMenu value={keyMode} onChange={event => setKeyMode(event.target.value as 'id' | 'uniqueKey')}><option value="uniqueKey">按唯一键</option><option value="id">按候选编号</option></NativeMenu></label>
        <label><span>每个身份总命中上限</span><NativeTextField type="number" min={0} value={maxWins} onChange={event => setMaxWins(event.target.value)} /></label>
        <small>填 1 可避免不同轮次重复中奖；填 0 不限制总次数。</small>
        <details><summary>单项容量覆盖</summary><label><span>单项容量 JSON</span><NativeTextArea rows={2} value={capacities} onChange={event => setCapacities(event.target.value)} placeholder={'{"1":2,"2":0}'} /></label><small>键对应当前名额身份；这里填 0 表示没有库存。</small></details>
        <NativeCheckbox label="启用强制必中" checked={guarantee} onChange={event => setGuarantee(event.target.checked)} />
        {guarantee ? <>
          <label><span>必中轮数</span><NativeTextField type="number" min={1} value={afterMisses} onChange={event => setAfterMisses(event.target.value)} /></label>
          <label><span>必中目标身份</span><NativeTextField value={targetKeys} onChange={event => setTargetKeys(event.target.value)} placeholder="1, 3" /></label>
          <small>目标用逗号分隔；含空格或逗号的身份可填写 JSON 数组。最多连续 N−1 轮不中，第 N 轮至少含一个目标；命中任意目标后重新计数。目标无库存时明确失败，不消耗轮次。</small>
        </> : null}
      </fieldset>
      <NativeButton variant="primary" disabled={busy} onClick={() => action(createSession)}>{pendingCreate ? '重试创建会话' : '创建抽奖会话'}</NativeButton>
    </div> : <div>
      <strong>{session.name}</strong><p>已完成 {session.round} 轮 · {session.config.candidates.length} 个候选 · 每轮 {session.config.count} 项{session.closed ? ' · 已关闭' : ''}</p>
      <div className="button-row"><NativeButton variant="primary" disabled={busy || (session.closed && !pendingDraw)} onClick={() => action(draw)}>{pendingDraw ? '重试本次抽取' : '抽取下一轮'}</NativeButton>
        <NativeButton disabled={busy} onClick={() => action(() => openSession(session.id))}>刷新本会话</NativeButton>
        {!session.closed ? <NativeButton disabled={busy || pendingDraw} onClick={() => action(async () => {
          await backend.close(session.id)
          if (active.current) { setSession(current => current ? { ...current, closed: true } : current); setNotice('会话已关闭，历史仍可重演') }
        })}>关闭抽奖会话</NativeButton> : null}</div>
      {pendingDraw ? <p>上次抽取尚未确认，请重试同一次抽取以取得已保存的结果。</p> : null}
      <details open={showConfig} onToggle={event => setShowConfig(event.currentTarget.open)}><summary>查看固定规则与候选</summary>{showConfig ? <NativeTextArea aria-label="固定规则与候选" rows={6} readOnly value={JSON.stringify(session.config, null, 2)} /> : null}</details>
      {result ? <section aria-label="抽奖结果"><strong>第 {result.round} 轮结果</strong><NativeTextArea aria-label="完整中奖结果" rows={4} readOnly value={result.values.join('\n')} /><details open={showResultDetails} onToggle={event => setShowResultDetails(event.currentTarget.open)}><summary>查看完整抽取数据</summary>{showResultDetails ? <NativeTextArea aria-label="完整抽取数据" rows={6} readOnly value={JSON.stringify(result, null, 2)} /> : null}</details></section> : null}
      <div aria-label="抽奖历史">{draws.map(item => <article key={item.id} className="random-diagnostic-panel"><strong>第 {item.round} 轮{item.guaranteed ? ' · 强制必中' : ''}</strong><small>{item.createdAt}</small><NativeButton disabled={busy} onClick={() => action(() => replay(item.id))}>查看并重演第 {item.round} 轮</NativeButton></article>)}</div>
      {moreDraws ? <NativeButton disabled={busy} onClick={() => action(historyMore)}>更早抽奖记录</NativeButton> : null}
    </div>}
  </section>
}