import { useEffect, useMemo, useRef, useState } from 'react'
import { Copy, Plus, Shuffle, Trash2, X } from 'lucide-react'
import { BufferedTextArea, NativeButton, NativeCheckbox, NativeSegmentedControl, NativeSelectField, NativeTextField } from '../ui/native'
import { formatResult, type OutputFormat } from '../random'
import { copyTextWithTemporaryTextarea, MAX_COMPLEX_BATCH_BYTES, MAX_GENERATION_COUNT, MAX_IMAGES_PER_MATERIAL, parseMaterialLines, validateMaterialImages } from './appSupport'
import { MaterialLinesInput } from './MaterialLinesInput'
import { drawTemporaryMaterials, TEMPORARY_TEXT_LIMIT, temporaryImageIdentity, temporaryMaterialKey, temporaryMaterialText, type TemporaryMaterial } from './simpleGeneration'
import '../styles/apple-simple-generation.css'

const PAGE_SIZE = 80

/** File 只在弹窗内保留；图片预览随列表删除、清空及关闭释放。 */
function TemporaryImage({ file }: { file: File }) {
  const ref = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const url = URL.createObjectURL(file)
    if (ref.current) ref.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])
  return <img ref={ref} alt={file.name} loading="lazy" />
}

/** 状态归属于范围弹窗，切换页签保留，关闭时通过卸载彻底丢弃。 */
export function SimpleGenerationPanel() {
  const [mode, setMode] = useState<'lines' | 'complex'>('lines')
  const [draft, setDraft] = useState('')
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [images, setImages] = useState<File[]>([])
  // 临时添加默认逐条保留，包括相同内容；需要去重时由用户明确开启。
  const [autoDeduplicate, setAutoDeduplicate] = useState(false)
  const [items, setItems] = useState<TemporaryMaterial[]>([])
  const [selected, setSelected] = useState<TemporaryMaterial[]>([])
  const [count, setCount] = useState('1')
  const [allowRepeat, setAllowRepeat] = useState(false)
  const [includeIndex, setIncludeIndex] = useState(true)
  const [format, setFormat] = useState<OutputFormat>('lines')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [visibleItems, setVisibleItems] = useState(PAGE_SIZE)
  const [visibleResults, setVisibleResults] = useState(PAGE_SIZE)
  const [adding, setAdding] = useState(false)
  const addAttempt = useRef(0)
  const pendingAdd = useRef(false)
  // 图片摘要是异步操作，关闭弹窗后不能把旧素材补回新的会话。
  useEffect(() => () => { addAttempt.current += 1 }, [])
  const nextId = useRef(1)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const complexRef = useRef<HTMLTextAreaElement>(null)
  const output = useMemo(() => formatResult(selected.map(temporaryMaterialText), format, includeIndex, ''), [selected, format, includeIndex])
  // 图片共用总展示预算，重复抽中多图素材时也不会按“素材数 × 图片数”膨胀。
  const imageResults = useMemo(() => {
    const entries: Array<{ file: File; label: string; key: string }> = []
    let total = 0
    for (const [drawIndex, item] of selected.entries()) {
      total += item.images.length
      for (let imageIndex = 0; imageIndex < item.images.length && entries.length < visibleResults; imageIndex += 1) {
        entries.push({ file: item.images[imageIndex], label: item.title || `图片素材 ${drawIndex + 1}`, key: `${drawIndex}:${imageIndex}` })
      }
    }
    return { entries, total }
  }, [selected, visibleResults])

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
    const next = [...items, ...additions.map((item) => ({ ...item, id: nextId.current++ }))]
    if (next.length > MAX_GENERATION_COUNT) { setError(`临时素材最多 ${MAX_GENERATION_COUNT} 条，请先删除部分素材`); return false }
    if (next.reduce((sum, item) => sum + item.title.length + item.value.length, 0) > TEMPORARY_TEXT_LIMIT
      || next.reduce((sum, item) => sum + item.images.reduce((bytes, file) => bytes + file.size, 0), 0) > MAX_COMPLEX_BATCH_BYTES) {
      setError('临时素材容量已满，请减少文本或图片后重试'); return false
    }
    // 全部被去重跳过时，候选池未变，保留已生成的结果。
    if (additions.length) { setItems(next); setSelected([]) }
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
    try {
      const imageKey = images.length ? await temporaryImageIdentity(images) : null
      if (attempt !== addAttempt.current) return
      if (add([{ title: title.trim(), value, images, imageKey }])) { setTitle(''); setText(''); setImages([]) }
    } finally {
      if (attempt === addAttempt.current) { pendingAdd.current = false; setAdding(false) }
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

  function generate() {
    try {
      setSelected(drawTemporaryMaterials(items, count.trim() ? Number(count) : NaN, allowRepeat))
      setVisibleResults(PAGE_SIZE)
      setError('')
      setNotice('已生成临时结果，可再次随机生成')
    } catch (cause) { setError(cause instanceof Error ? cause.message : '暂时无法生成，请重试') }
  }

  function clear() {
    setDraft(''); setTitle(''); setText(''); setImages([]); setItems([]); setSelected([])
    setVisibleItems(PAGE_SIZE); setVisibleResults(PAGE_SIZE); setError(''); setNotice('临时素材与结果已清空')
  }

  return <section className="simple-generation-panel" aria-label="简单生成" aria-busy={adding} inert={adding}>
    <p className="simple-generation-hint">每条素材都可参与随机抽取。仅在当前界面暂存，关闭后自动清空，不保存到素材库或历史。</p>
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
        <NativeButton className="native-icon-action" aria-label={`删除临时素材 ${index + 1}`} onClick={() => { setItems((current) => current.filter((entry) => entry.id !== item.id)); setSelected([]); setError(''); setNotice('已删除临时素材') }}><X size={16} /></NativeButton>
      </li>)}</ol> : <small>尚未添加临时素材</small>}
      {items.length > visibleItems ? <NativeButton onClick={() => setVisibleItems((current) => current + PAGE_SIZE)}>显示更多素材</NativeButton> : null}
    </section>
    <div className="simple-generation-options">
      <label><span>生成数量</span><NativeTextField type="number" min={1} max={MAX_GENERATION_COUNT} step={1} value={count} onChange={(event) => setCount(event.target.value)} /></label>
      <NativeSelectField label="输出格式" value={format} onChange={setFormat} options={[{ value: 'lines', label: '换行' }, { value: 'comma', label: '逗号' }, { value: 'space', label: '空格' }, { value: 'tab', label: '制表符' }, { value: 'table', label: '表格' }]} />
      <NativeCheckbox label="允许重复" checked={allowRepeat} onChange={(event) => setAllowRepeat(event.target.checked)} />
      <NativeCheckbox label="带序号" checked={includeIndex} onChange={(event) => setIncludeIndex(event.target.checked)} />
    </div>
    {error ? <p role="alert">{error}</p> : null}
    <div className="simple-generation-row"><NativeButton className="native-action-button primary" data-simple-generation-submit disabled={!items.length || adding} onClick={generate}><Shuffle size={16} />开始随机生成</NativeButton><span role="status">{adding ? '正在检查图片内容…' : notice}</span></div>
    <section className="simple-generation-results" aria-label="简单生成结果">
      <div className="simple-generation-row"><strong>生成结果 · {selected.length} 条</strong><NativeButton className="native-action-button" disabled={!selected.length} onClick={() => setNotice(copyTextWithTemporaryTextarea(output) ? '已复制结果' : '复制失败，请选择结果后复制')}><Copy size={16} />复制结果</NativeButton></div>
      {selected.length ? <><pre>{output}</pre>{imageResults.entries.map(({ file, label, key }) => <div className="simple-generation-images" key={key}><strong>{label}</strong><TemporaryImage file={file} /></div>)}{imageResults.total > visibleResults ? <NativeButton onClick={() => setVisibleResults((current) => current + PAGE_SIZE)}>显示更多图片结果</NativeButton> : null}</> : <small>添加素材后，点击“开始随机生成”查看结果。</small>}
    </section>
  </section>
}