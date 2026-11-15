import { useEffect, useRef, useState } from 'react'
import { Library, Pencil, Plus, Trash2, X } from 'lucide-react'
import { BufferedTextArea, NativeButton, NativeCheckbox, NativeSegmentedControl, NativeTextField } from '../ui/native'
import { MAX_COMPLEX_BATCH_BYTES, MAX_GENERATION_COUNT, MAX_IMAGES_PER_MATERIAL, validateMaterialImages, type MaterialCategory, type MaterialGroup } from './appSupport'
import { MaterialLinesInput } from './MaterialLinesInput'
import { TEMPORARY_TEXT_LIMIT, prepareTemporaryMaterialLines, replaceTemporaryMaterial, temporaryImageIdentity, temporaryMaterialKey, temporaryMaterialText, type TemporaryMaterial } from './simpleGeneration'
import { TemporaryMaterialEditDialog } from './TemporaryMaterialEditDialog'
import { TemporaryMaterialImagePicker } from './TemporaryMaterialImagePicker'
import { TemporaryMaterialSaveDialog } from './TemporaryMaterialSaveDialog'
import type { TemporaryMaterialPositionCreation, TemporaryMaterialSaveSession, TemporaryMaterialSaveState } from './temporaryMaterialSave'
import '../styles/apple-simple-generation.css'

const PAGE_SIZE = 80

type SimpleGenerationPanelProps = {
  items: TemporaryMaterial[]
  onChange: (items: TemporaryMaterial[]) => void
  onBusyChange?: (busy: boolean) => void
  groups?: MaterialGroup[]
  /** 服务端原始目录快照；显示排序变化不代表刷新。 */
  catalogGroups?: MaterialGroup[]
  categories?: MaterialCategory[]
  saveDisabled?: boolean
  save?: TemporaryMaterialSaveState
  onLibrarySaved?: () => void | Promise<unknown>
}

/** 编辑临时素材草稿，显式选择保存位置后可永久入库；应用后由主生成模块抽取。 */
export function SimpleGenerationPanel({ items, onChange, onBusyChange, groups = [], catalogGroups = groups, categories = [], saveDisabled = false, onLibrarySaved, save }: SimpleGenerationPanelProps) {
  const [mode, setMode] = useState<'lines' | 'complex'>('lines')
  const [draft, setDraft] = useState('')
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [images, setImages] = useState<File[]>([])
  // 临时添加默认逐条保留，包括相同内容；需要去重时由用户明确开启。
  const [autoDeduplicate, setAutoDeduplicate] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [page, setPage] = useState(0)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<TemporaryMaterial | null>(null)
  const [localSaveSession, setLocalSaveSession] = useState<TemporaryMaterialSaveSession | null>(null)
  const [localPositionCreation, setLocalPositionCreation] = useState<TemporaryMaterialPositionCreation | null>(null)
  const saveState = save ?? { session: localSaveSession, onChange: setLocalSaveSession, positionCreation: localPositionCreation, onPositionCreationChange: setLocalPositionCreation }
  const [saveOpen, setSaveOpen] = useState(false)
  const [saveVisited, setSaveVisited] = useState(false)
  const addAttempt = useRef(0)
  const pendingAdd = useRef(false)
  const onBusyChangeRef = useRef(onBusyChange)
  useEffect(() => { onBusyChangeRef.current = onBusyChange }, [onBusyChange])
  // 图片摘要是异步操作，关闭弹窗后不能把旧素材补回新的会话。
  useEffect(() => () => { addAttempt.current += 1; onBusyChangeRef.current?.(false) }, [])
  const nextId = useRef(1)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const complexRef = useRef<HTMLTextAreaElement>(null)
  const listRef = useRef<HTMLOListElement>(null)
  const lastPage = Math.max(0, Math.ceil(items.length / PAGE_SIZE) - 1)
  const currentPage = Math.min(page, lastPage)
  // 删除末页或清空后立即回到有效页，列表始终只挂载一页条目。
  if (page !== currentPage) setPage(currentPage)
  const offset = currentPage * PAGE_SIZE
  useEffect(() => { listRef.current?.scrollTo({ top: 0, behavior: 'instant' }) }, [currentPage])

  function add(entries: Array<Omit<TemporaryMaterial, 'id'>>, { totalCount = entries.length, deduplicated = false } = {}) {
    const seen = new Set(autoDeduplicate && !deduplicated ? items.map(temporaryMaterialKey).filter((key) => key !== null) : [])
    const additions = entries.filter((item) => {
      if (!autoDeduplicate || deduplicated) return true
      const identity = temporaryMaterialKey(item)
      if (identity === null) return true
      if (seen.has(identity)) return false
      seen.add(identity)
      return true
    })
    // 既有池可能在打开编辑器前已应用；新增编号始终从当前最大值继续。
    nextId.current = Math.max(nextId.current, items.reduce((maximum, item) => Math.max(maximum, item.id), 0) + 1)
    const next = [...items, ...additions.map((item) => ({ ...item, id: nextId.current++ }))]
    if (next.length > MAX_GENERATION_COUNT) { setError(`临时素材最多 ${MAX_GENERATION_COUNT} 条，请先删除部分素材`); return false }
    if (next.reduce((sum, item) => sum + item.title.length + item.value.length, 0) > TEMPORARY_TEXT_LIMIT
      || next.reduce((sum, item) => sum + item.images.reduce((bytes, file) => bytes + file.size, 0), 0) > MAX_COMPLEX_BATCH_BYTES) {
      setError('临时素材容量已满，请减少文本或图片后重试'); return false
    }
    if (additions.length) onChange(next)
    setError('')
    setNotice(`已添加 ${additions.length} 条临时素材${additions.length < totalCount ? `，跳过 ${totalCount - additions.length} 条重复素材` : ''}`)
    return true
  }

  function addLines() {
    // 缓冲输入尚未提交时也读取当前可见文本，快速点击不会丢失末次输入。
    try {
      const { entries, totalCount } = prepareTemporaryMaterialLines(textareaRef.current?.value ?? draft, items, autoDeduplicate)
      if (!totalCount) { setError('请每行输入一条素材'); return }
      if (add(entries, { totalCount, deduplicated: true })) setDraft('')
    } catch (cause) { setError(cause instanceof Error ? cause.message : '临时素材添加失败，请重试') }
  }

  async function addComplex() {
    if (pendingAdd.current) return
    const value = (complexRef.current?.value ?? text).trim()
    if (!value && !images.length) { setError('请输入文本或选择图片'); return }
    const attempt = ++addAttempt.current
    pendingAdd.current = true
    setAdding(true)
    onBusyChangeRef.current?.(true)
    try {
      const imageKey = images.length ? await temporaryImageIdentity(images, () => attempt === addAttempt.current) : null
      if (attempt !== addAttempt.current) return
      if (add([{ title: title.trim(), value, images, imageKey }])) { setTitle(''); setText(''); setImages([]) }
    } finally {
      if (attempt === addAttempt.current) { pendingAdd.current = false; setAdding(false); onBusyChangeRef.current?.(false) }
    }
  }

  function addImages(files: File[]) {
    const { accepted, warning } = validateMaterialImages(files)
    const next = [...images, ...accepted]
    if (next.length > MAX_IMAGES_PER_MATERIAL || next.reduce((sum, file) => sum + file.size, 0) > MAX_COMPLEX_BATCH_BYTES) {
      setError('图片数量或容量超出限制，请减少后重试'); return
    }
    setImages(next)
    setError(warning)
  }

  function clear() {
    setDraft(''); setTitle(''); setText(''); setImages([]); onChange([])
    setEditing(null); setPage(0); setError(''); setNotice('临时素材已清空')
  }

  return <section className="simple-generation-panel" aria-label="简单生成" aria-busy={adding} inert={adding}>
    <div className="simple-generation-intro">
      <p>添加素材，回到生成页统一抽取；也可永久保存到素材库。</p>
      <small>临时使用 · 不保存历史</small>
    </div>
    <div className="simple-generation-workspace">
      <section className="simple-generation-composer" aria-label="添加临时素材">
        <NativeSegmentedControl label="临时素材添加方式" value={mode} onChange={setMode} options={[{ value: 'lines', label: '按行添加' }, { value: 'complex', label: '复杂素材' }]} />
        <div className="simple-generation-lines" hidden={mode !== 'lines'}>
          <MaterialLinesInput value={draft} onValueChange={setDraft} textareaRef={textareaRef} autoDeduplicate={autoDeduplicate} onAutoDeduplicateChange={setAutoDeduplicate} temporary>
            <NativeButton className="native-action-button primary" onClick={addLines}><Plus size={16} />添加到临时素材</NativeButton>
          </MaterialLinesInput>
        </div>
        <div className="simple-generation-complex" hidden={mode !== 'complex'} onPaste={(event) => {
          const files = Array.from(event.clipboardData.files)
          if (files.length) {
            // 混合粘贴交给原生输入保留纯文字和选区，仅图片粘贴才阻止默认行为。
            if (!event.clipboardData.getData('text/plain')) event.preventDefault()
            addImages(files)
          }
        }} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); addImages(Array.from(event.dataTransfer.files)) }}>
          <label>
            <span>素材标题</span>
            <NativeTextField aria-label="临时素材标题" placeholder="选填，方便识别素材" maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label>
            <span>素材内容</span>
            <BufferedTextArea ref={complexRef} aria-label="临时复杂素材内容" placeholder="多行文本作为一条完整素材，也可粘贴或拖入图片" value={text} onValueChange={setText} rows={5} />
          </label>
          <TemporaryMaterialImagePicker files={images} onAdd={addImages} onRemove={(index) => setImages((current) => current.filter((_, position) => position !== index))} />
          <div className="button-row">
            <NativeCheckbox label="自动去重" checked={autoDeduplicate} onChange={(event) => setAutoDeduplicate(event.target.checked)} />
            <NativeButton className="native-action-button primary" onClick={addComplex}><Plus size={16} />添加到临时素材</NativeButton>
          </div>
        </div>
      </section>
      <section className="simple-generation-materials" aria-label="临时素材">
        <div className="simple-generation-list-heading">
          <div><strong>暂存 {items.length} 条素材</strong><small>支持逐条编辑与删除</small></div>
          <span className="button-row" style={{ flexWrap: 'wrap' }}>
            <NativeButton className="native-action-button" disabled={(!items.length && !saveState.session && !saveState.positionCreation) || saveDisabled} onClick={() => { setSaveVisited(true); setSaveOpen(true) }}><Library size={16} />{saveState.session ? '继续确认保存' : saveState.positionCreation ? '继续确认位置' : '保存到素材库'}</NativeButton>
            <NativeButton className="native-action-button" onClick={clear}><Trash2 size={16} />清空全部</NativeButton>
          </span>
        </div>
        {items.length ? <ol ref={listRef}>{items.slice(offset, offset + PAGE_SIZE).map((item, index) => <li className="simple-generation-item" key={item.id}>
          <span className="simple-generation-index">{offset + index + 1}. </span>
          <span className="simple-generation-item-copy" title={temporaryMaterialText(item)}>
            {item.title ? <strong>{item.title}</strong> : null}
            <span>{(item.value || item.images.map((file) => file.name).join('、')).slice(0, 160)}</span>
            {item.images.length ? <small>{item.images.length} 张图片</small> : null}
          </span>
          <span className="simple-generation-item-actions">
            <NativeButton className="native-action-button simple-generation-edit-action" aria-label={`编辑临时素材 ${offset + index + 1}`} onClick={() => setEditing(item)}>
              <Pencil size={16} /><span>编辑</span>
            </NativeButton>
            <NativeButton className="native-icon-action quiet danger" aria-label={`删除临时素材 ${offset + index + 1}`} title="删除这条素材" onClick={() => {
              onChange(items.filter((entry) => entry.id !== item.id))
              setError('')
              setNotice('已删除临时素材')
            }}><X size={16} /></NativeButton>
          </span>
        </li>)}</ol> : <div className="simple-generation-empty">
          <Plus size={24} aria-hidden="true" />
          <strong>还没有临时素材</strong>
          <small>在录入区添加内容，素材会显示在这里。</small>
        </div>}
        {items.length > PAGE_SIZE ? <div role="group" aria-label="临时素材分页">
          <small role="status">第 {offset + 1}–{Math.min(items.length, offset + PAGE_SIZE)} 条，共 {items.length} 条</small>
          <div className="button-row" style={{ flexWrap: 'wrap' }}>
            {lastPage > 1 ? <NativeButton className="native-action-button" aria-label="首页临时素材" disabled={currentPage === 0} onClick={() => setPage(0)}>首页</NativeButton> : null}
            <NativeButton className="native-action-button" aria-label="上一页临时素材" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>上一页</NativeButton>
            <NativeButton className="native-action-button" aria-label="下一页临时素材" disabled={currentPage === lastPage} onClick={() => setPage(currentPage + 1)}>下一页</NativeButton>
            {lastPage > 1 ? <NativeButton className="native-action-button" aria-label="末页临时素材" disabled={currentPage === lastPage} onClick={() => setPage(lastPage)}>末页</NativeButton> : null}
          </div>
        </div> : null}
      </section>
    </div>
    {error ? <p className="simple-generation-error" role="alert">{error}</p> : null}
    <span className="simple-generation-notice" role="status">{adding ? '正在检查图片内容…' : notice}</span>
    {saveVisited ? <TemporaryMaterialSaveDialog saveState={saveState} open={saveOpen} items={items} groups={groups} catalogGroups={catalogGroups} categories={categories} disabled={saveDisabled} onLibrarySaved={onLibrarySaved} onClose={() => setSaveOpen(false)} onComplete={({ savedCount, skippedCount }) => {
      setSaveOpen(false); setError(''); setNotice(`已永久保存 ${savedCount} 条素材${skippedCount ? `，跳过 ${skippedCount} 条重复素材` : ''}`)
    }} /> : null}
    {editing ? <TemporaryMaterialEditDialog key={editing.id} item={editing} onClose={() => setEditing(null)} onSave={(replacement) => {
      onChange(replaceTemporaryMaterial(items, replacement, autoDeduplicate))
      setError(''); setNotice('已修改临时素材')
    }} /> : null}
  </section>
}