import { useEffect, useRef, useState } from 'react'
import { Pencil, Plus, Trash2, X } from 'lucide-react'
import { BufferedTextArea, NativeButton, NativeCheckbox, NativeSegmentedControl, NativeTextField } from '../ui/native'
import { MAX_COMPLEX_BATCH_BYTES, MAX_GENERATION_COUNT, MAX_IMAGES_PER_MATERIAL, parseMaterialLines, validateMaterialImages } from './appSupport'
import { MaterialLinesInput } from './MaterialLinesInput'
import { TEMPORARY_TEXT_LIMIT, replaceTemporaryMaterial, temporaryImageIdentity, temporaryMaterialKey, temporaryMaterialText, type TemporaryMaterial } from './simpleGeneration'
import { TemporaryMaterialEditDialog } from './TemporaryMaterialEditDialog'
import '../styles/apple-simple-generation.css'

const PAGE_SIZE = 80

type SimpleGenerationPanelProps = {
  items: TemporaryMaterial[]
  onChange: (items: TemporaryMaterial[]) => void
  onBusyChange?: (busy: boolean) => void
}

/** 只编辑临时素材草稿，应用后由主生成模块使用统一规则与结果展示。 */
export function SimpleGenerationPanel({ items, onChange, onBusyChange }: SimpleGenerationPanelProps) {
  const [mode, setMode] = useState<'lines' | 'complex'>('lines')
  const [draft, setDraft] = useState('')
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [images, setImages] = useState<File[]>([])
  // 临时添加默认逐条保留，包括相同内容；需要去重时由用户明确开启。
  const [autoDeduplicate, setAutoDeduplicate] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [visibleItems, setVisibleItems] = useState(PAGE_SIZE)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<TemporaryMaterial | null>(null)
  const addAttempt = useRef(0)
  const pendingAdd = useRef(false)
  const onBusyChangeRef = useRef(onBusyChange)
  useEffect(() => { onBusyChangeRef.current = onBusyChange }, [onBusyChange])
  // 图片摘要是异步操作，关闭弹窗后不能把旧素材补回新的会话。
  useEffect(() => () => { addAttempt.current += 1; onBusyChangeRef.current?.(false) }, [])
  const nextId = useRef(1)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const complexRef = useRef<HTMLTextAreaElement>(null)

  function add(entries: Array<Omit<TemporaryMaterial, 'id'>>) {
    const seen = new Set(autoDeduplicate ? items.map(temporaryMaterialKey).filter((key) => key !== null) : [])
    const additions = entries.filter((item) => {
      if (!autoDeduplicate) return true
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
    setNotice(`已添加 ${additions.length} 条临时素材${additions.length < entries.length ? `，跳过 ${entries.length - additions.length} 条重复素材` : ''}`)
    return true
  }

  function addLines() {
    // 缓冲输入尚未提交时也读取当前可见文本，快速点击不会丢失末次输入。
    const values = parseMaterialLines(textareaRef.current?.value ?? draft)
    if (!values.length) { setError('请每行输入一条素材'); return }
    if (add(values.map((value) => ({ value, title: '', images: [] })))) setDraft('')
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
      const imageKey = images.length ? await temporaryImageIdentity(images) : null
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
    setEditing(null); setVisibleItems(PAGE_SIZE); setError(''); setNotice('临时素材已清空')
  }

  return <section className="simple-generation-panel" aria-label="简单生成" aria-busy={adding} inert={adding}>
    <p className="simple-generation-hint">在这里添加临时素材，点击“使用临时素材”后返回生成模块生成。临时素材不写入素材库，生成结果不保存历史。</p>
    <NativeSegmentedControl label="临时素材添加方式" value={mode} onChange={setMode} options={[{ value: 'lines', label: '按行添加' }, { value: 'complex', label: '复杂素材' }]} />
    <div hidden={mode !== 'lines'}>
      <MaterialLinesInput value={draft} onValueChange={setDraft} textareaRef={textareaRef} autoDeduplicate={autoDeduplicate} onAutoDeduplicateChange={setAutoDeduplicate} temporary>
        <NativeButton className="native-action-button primary" onClick={addLines}><Plus size={16} />添加到临时素材</NativeButton>
      </MaterialLinesInput>
    </div>
    <div className="simple-generation-complex" hidden={mode !== 'complex'} onPaste={(event) => {
      const files = Array.from(event.clipboardData.files)
      if (files.length) { event.preventDefault(); addImages(files) }
    }} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); addImages(Array.from(event.dataTransfer.files)) }}>
      <NativeTextField aria-label="临时素材标题" placeholder="素材标题，可不填" maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} />
      <BufferedTextArea ref={complexRef} aria-label="临时复杂素材内容" placeholder="输入多行文本，作为一条完整素材；也可粘贴或拖入图片" value={text} onValueChange={setText} rows={5} />
      <label><span>选择图片</span><NativeTextField type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple onChange={(event) => { addImages(Array.from(event.target.files ?? [])); event.target.value = '' }} /></label>
      {images.map((file, index) => <div className="simple-generation-row" key={index}><span>{file.name}</span><NativeButton aria-label={`移除待添加图片 ${index + 1}`} onClick={() => setImages((current) => current.filter((_, position) => position !== index))}><X size={16} /></NativeButton></div>)}
      <div className="button-row"><NativeCheckbox label="自动去重" checked={autoDeduplicate} onChange={(event) => setAutoDeduplicate(event.target.checked)} /><NativeButton className="native-action-button primary" onClick={addComplex}><Plus size={16} />添加到临时素材</NativeButton></div>
    </div>
    <section className="simple-generation-materials" aria-label="临时素材">
      <div className="simple-generation-row"><strong>暂存 {items.length} 条素材</strong><NativeButton className="native-action-button" onClick={clear}><Trash2 size={16} />清空全部</NativeButton></div>
      {items.length ? <ol>{items.slice(0, visibleItems).map((item, index) => <li className="simple-generation-row" key={item.id}>
        <span title={temporaryMaterialText(item)}>{index + 1}. {temporaryMaterialText(item).slice(0, 160)}{item.images.length ? `（${item.images.length} 张图片）` : ''}</span>
        <NativeButton className="native-icon-action" aria-label={`编辑临时素材 ${index + 1}`} onClick={() => setEditing(item)}><Pencil size={16} /></NativeButton>
        <NativeButton className="native-icon-action" aria-label={`删除临时素材 ${index + 1}`} onClick={() => { onChange(items.filter((entry) => entry.id !== item.id)); setError(''); setNotice('已删除临时素材') }}><X size={16} /></NativeButton>
      </li>)}</ol> : <small>尚未添加临时素材</small>}
      {items.length > visibleItems ? <NativeButton onClick={() => setVisibleItems((current) => current + PAGE_SIZE)}>显示更多素材</NativeButton> : null}
    </section>
    {error ? <p role="alert">{error}</p> : null}
    <span role="status">{adding ? '正在检查图片内容…' : notice}</span>
    {editing ? <TemporaryMaterialEditDialog key={editing.id} item={editing} onClose={() => setEditing(null)} onSave={(replacement) => {
      onChange(replaceTemporaryMaterial(items, replacement, autoDeduplicate))
      setError(''); setNotice('已修改临时素材')
    }} /> : null}
  </section>
}