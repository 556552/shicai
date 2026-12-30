import '../styles/apple-reading-workspace.css'
import {
  Bookmark,
  Brain,
  Highlighter,
  LoaderCircle,
  Maximize2,
  MessageSquareText,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { readerTypographyClassNames, type DisplayReaderConfig } from '../displayEngine'
import { NativeButton, NativeMenu, NativeSegmentedControl, NativeTextArea, NativeTextField } from '../ui/native'
import type { MaterialGroup, MaterialItem } from './appSupport'
import { DisplayLinkifiedText } from '../DisplayLinkifiedText'
import { subscribeResolvedColorScheme } from '../colorScheme'
import { highlightTextTone } from './highlightContrast'
import { useMaterialRelationBackend, useReadingBackend } from './backendHooks'
import { useStableEvent } from './useAppEnvironment'
import { nodeLabel } from './materialRelationErrors'
import type { MaterialRelation } from './materialRelations'
import { readingWorkspaceMatches, withReadingInsights, type ReadingAnnotation, type ReadingAnnotationType, type ReadingStatus, type ReadingWorkspace } from './reading'
import { annotatedTextSegments } from './readingSegments'
import { READING_PROGRESS_SAVE_DELAY_MS } from './appRuntimeConstants'
import { offlineQueueScope } from './offlineQueueScope'
import { saveReadingProgress } from './readingProgressWrites'
import {
  configureReadingVoice,
  pauseReadingText,
  playReadingText,
  readingSpeechVoices,
  readingPlaybackPosition,
  releaseStoppedReadingProgress,
  readingTtsSnapshot,
  recommendedReadingSpeechVoices,
  resumeReadingText,
  stopReadingText,
  useReadingTts,
} from './readingTts'

type ReadingWorkspacePanelProps = {
  item: Pick<MaterialItem, 'id' | 'groupId' | 'title' | 'value'>
  groups: Array<Pick<MaterialGroup, 'id' | 'name'>>
  linkify?: boolean
  reader?: DisplayReaderConfig | null
  onOpenRelatedMaterial?: (item: MaterialItem) => void
}

type SelectedTextRange = {
  startOffset: number
  endOffset: number
  excerpt: string
}

const ANNOTATION_PAGE_SIZE = 50

function withPlaybackPosition(workspace: ReadingWorkspace): ReadingWorkspace {
  const offset = readingPlaybackPosition(workspace.itemId)
  if (offset === null) return workspace
  const positionOffset = Math.min(workspace.textLength, offset)
  const progress = workspace.textLength ? positionOffset / workspace.textLength : 0
  return { ...workspace, state: { ...workspace.state, progress, positionOffset, positionLabel: `朗读至 ${Math.round(progress * 100)}%`, status: progress >= 0.98 ? 'read' : 'reading' } }
}

function defaultHighlightColor() {
  // 原生颜色输入和保存接口都需要实际颜色值，不能传 CSS var() 表达式。
  return getComputedStyle(document.documentElement).getPropertyValue('--apple-highlight-color').trim()
}

export function ReadingWorkspacePanel(props: ReadingWorkspacePanelProps) {
  // 切换素材时隔离选区、草稿和异步写入，旧请求只会回到已卸载的面板。
  return <ReadingItemPanel key={props.item.id} {...props} />
}

function ReadingItemPanel({ item, groups, linkify = true, reader, onOpenRelatedMaterial }: ReadingWorkspacePanelProps) {
  const backend = useReadingBackend()
  const relationBackend = useMaterialRelationBackend()
  const [related, setRelated] = useState<MaterialRelation[]>([])
  const tts = useReadingTts()
  const loadSequence = useRef(0)
  const readerRef = useRef<HTMLDivElement | null>(null)
  const noteEditorRef = useRef<HTMLTextAreaElement | null>(null)
  const progressTimerRef = useRef<number | null>(null)
  const readingScopeRef = useRef(offlineQueueScope())
  const progressFrameRef = useRef(0)
  const progressRevisionRef = useRef(0)
  const latestProgressRef = useRef({ progress: 0, positionOffset: 0, positionLabel: '' })
  const restoredItemRef = useRef<number | null>(null)
  const restoredScrollTopRef = useRef<number | null>(null)
  const generatedItemRef = useRef<number | null>(null)
  const [workspace, setWorkspace] = useState<ReadingWorkspace | null>(null)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [selection, setSelection] = useState<SelectedTextRange | null>(null)
  const [zenMode, setZenMode] = useState(false)
  const [noteDraft, setNoteDraft] = useState('')
  const [highlightColor, setHighlightColor] = useState(defaultHighlightColor)
  const [highlightBackdrop, setHighlightBackdrop] = useState('')
  const [editingAnnotation, setEditingAnnotation] = useState<ReadingAnnotation | null>(null)
  const [annotationPage, setAnnotationPage] = useState({ itemId: item.id, page: 0 })
  const [targetGroupId, setTargetGroupId] = useState(item.groupId)
  const [speechRate, setSpeechRate] = useState(tts.rate)
  const [voiceUri, setVoiceUri] = useState(tts.voiceUri)
  const [voices, setVoices] = useState(() => readingSpeechVoices())
  const [showAllVoices, setShowAllVoices] = useState(false)

  useLayoutEffect(() => {
    // 每次主题变化只解析一次阅读底色；专注模式的正文透明，仍压在同一个 surface 上。
    const updateBackdrop = () => {
      const probe = document.createElement('span')
      probe.style.display = 'none'
      probe.style.color = 'var(--apple-surface)'
      document.documentElement.append(probe)
      setHighlightBackdrop(getComputedStyle(probe).color)
      probe.remove()
    }
    updateBackdrop()
    return subscribeResolvedColorScheme(updateBackdrop)
  }, [])

  const loadWorkspace = useCallback(() => {
    const request = ++loadSequence.current
    return backend.getWorkspace(item.id).then((response) => {
      if (request !== loadSequence.current) return
      if (response.itemId !== item.id) throw new Error('阅读内容不匹配，请重试')
      const loaded = withPlaybackPosition(response)
      setError('')
      setSelection(null)
      setEditingAnnotation(null)
      setTargetGroupId(item.groupId)
      setWorkspace(loaded)
      latestProgressRef.current = {
        progress: loaded.state.progress,
        positionOffset: loaded.state.positionOffset,
        positionLabel: loaded.state.positionLabel,
      }
    }).catch((reason) => {
      if (request !== loadSequence.current) return
      setError(reason instanceof Error ? reason.message : String(reason))
    })
  }, [backend, item.groupId, item.id])

  useEffect(() => {
    let cancelled = false
    restoredItemRef.current = null
    restoredScrollTopRef.current = null
    generatedItemRef.current = null
    void loadWorkspace()
    void relationBackend.loadRelations(item.id, 20).then((rows) => {
      if (!cancelled) setRelated(rows)
    }).catch(() => {
      if (!cancelled) setRelated([])
    })
    return () => {
      cancelled = true
      loadSequence.current += 1
    }
  }, [item.id, loadWorkspace, relationBackend])

  useEffect(() => {
    const synth = window.speechSynthesis
    // 受限浏览器可能没有系统朗读能力，保留正文阅读与标注操作。
    if (!synth) return
    const refreshVoices = () => setVoices(readingSpeechVoices())
    refreshVoices()
    synth.addEventListener?.('voiceschanged', refreshVoices)
    return () => synth.removeEventListener?.('voiceschanged', refreshVoices)
  }, [])

  useEffect(() => {
    if (!workspace || !readingWorkspaceMatches(workspace, item.id) || restoredItemRef.current === item.id) return
    const positionOffset = workspace.state.positionOffset
    const frame = window.requestAnimationFrame(() => {
      const reader = readerRef.current
      if (!reader) return
      restoredItemRef.current = item.id
      const ratio = item.value.length
        ? Math.max(0, Math.min(1, positionOffset / item.value.length))
        : 0
      reader.scrollTop = ratio * Math.max(0, reader.scrollHeight - reader.clientHeight)
      restoredScrollTopRef.current = reader.scrollTop
    })
    return () => window.cancelAnimationFrame(frame)
  }, [item.id, item.value.length, workspace])

  useEffect(() => {
    if (!readingWorkspaceMatches(workspace, item.id) || generatedItemRef.current === item.id) return
    if (!workspace?.insightsStale || item.value.trim().length < 80) return
    const itemId = item.id
    generatedItemRef.current = itemId
    let cancelled = false
    void backend.generateInsights(itemId, false)
      .then((insights) => {
        if (cancelled) return
        setWorkspace((current) => withReadingInsights(current, itemId, insights))
      })
      .catch((reason) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason))
      })
    return () => { cancelled = true }
  }, [backend, item.id, item.value, workspace])

  useEffect(() => {
    const positionOffset = readingPlaybackPosition(item.id)
    if (positionOffset === null) return
    // 精确位置始终保留；显示仍按段更新，短文停止后也能从最后一个字继续。
    progressRevisionRef.current += 1
    const progress = item.value.length ? positionOffset / item.value.length : 0
    const positionLabel = `朗读至 ${Math.round(progress * 100)}%`
    latestProgressRef.current = { progress, positionOffset, positionLabel }
    const frame = window.requestAnimationFrame(() => setWorkspace((current) => {
      if (!current || current.itemId !== item.id || (tts.status === 'playing' && positionOffset !== 0 && Math.abs(current.state.positionOffset - positionOffset) < 180)) return current
      return { ...current, state: { ...current.state, ...latestProgressRef.current, status: progress >= 0.98 ? 'read' : 'reading' } }
    }))
    return () => window.cancelAnimationFrame(frame)
  }, [item.id, item.value.length, tts])

  useEffect(() => () => {
    if (progressFrameRef.current) {
      window.cancelAnimationFrame(progressFrameRef.current)
      progressFrameRef.current = 0
    }
    if (progressTimerRef.current !== null) {
      window.clearTimeout(progressTimerRef.current)
      progressTimerRef.current = null
      const latest = latestProgressRef.current
      // 活跃朗读由会话层保存；面板卸载不能用旧滚动位置覆盖最新朗读进度。
      if (readingTtsSnapshot().itemId !== item.id && readingScopeRef.current === offlineQueueScope()) {
        void saveReadingProgress(item.id, latest, { scope: readingScopeRef.current }).catch((error) => {
          if (!(error instanceof DOMException && error.name === 'AbortError')) console.warn('关闭阅读器时未能保存进度')
        })
      }
    }
  }, [backend, item.id])

  const activeWorkspace = readingWorkspaceMatches(workspace, item.id) ? workspace : null
  const textSegments = useMemo(
    () => annotatedTextSegments(item.value, activeWorkspace?.annotations ?? []),
    [activeWorkspace?.annotations, item.value],
  )
  // 进度滚动不改变正文或颜色，复用已构造的节点，避免逐帧协调全部文本片段。
  const readingText = useMemo(() => {
    let segmentIndex = 0
    let segmentOffset = 0
    // 分段排版仍保留全部原始分隔字符，Range 字符偏移与已有批注、书签保持一致。
    return item.value.split(/((?:\r?\n){2,})/).map((paragraph, index) => {
      let remaining = paragraph.length
      const content = []
      while (remaining > 0 && segmentIndex < textSegments.length) {
        const segment = textSegments[segmentIndex]
        const length = Math.min(remaining, segment.text.length - segmentOffset)
        const text = segment.text.slice(segmentOffset, segmentOffset + length)
        const key = `${index}:${segmentIndex}:${segmentOffset}`
        content.push(segment.annotation ? (
          <mark
            className={`reading-mark reading-mark-${segment.annotation.annotationType}`}
            style={safeHighlightStyle(segment.annotation.color, highlightBackdrop)}
            key={key}
            title={segment.annotation.note || readingAnnotationLabel(segment.annotation.annotationType)}
          >
            <DisplayLinkifiedText enabled={linkify} text={text} />
          </mark>
        ) : <span key={key}><DisplayLinkifiedText enabled={linkify} text={text} /></span>)
        remaining -= length
        segmentOffset += length
        if (segmentOffset === segment.text.length) { segmentIndex += 1; segmentOffset = 0 }
      }
      const separator = /^(?:\r?\n){2,}$/.test(paragraph)
      const title = Boolean(item.title && paragraph.trim() === item.title.trim())
      const heading = paragraph.length <= 80 && /^(?:#{1,6}\s+|[一二三四五六七八九十百]+[、．.]|第[一二三四五六七八九十百0-9]+[章节篇部])/.test(paragraph.trim())
      const className = separator ? 'reading-paragraph-separator'
        : title ? 'reading-paragraph reading-paragraph-title'
          : heading ? 'reading-paragraph reading-paragraph-heading' : 'reading-paragraph'
      return <span className={className} key={index}>{content}</span>
    })
  }, [highlightBackdrop, item.title, item.value, linkify, textSegments])
  const recommendedVoices = useMemo(
    () => recommendedReadingSpeechVoices(
      voices,
      document.documentElement.lang || navigator.language || 'zh-CN',
      voiceUri,
    ),
    [voiceUri, voices],
  )
  const visibleVoices = showAllVoices ? voices : recommendedVoices

  function runAction(action: () => Promise<void>) {
    setWorking(true)
    setError('')
    setNotice('')
    void action()
      .catch((reason) => setError(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => setWorking(false))
  }

  function scheduleProgressSave(progressValue: number, positionOffset: number, positionLabel: string) {
    const progress = Math.max(0, Math.min(1, progressValue))
    const latest = latestProgressRef.current
    if (latest.progress === progress && latest.positionOffset === positionOffset && latest.positionLabel === positionLabel) {
      return
    }
    releaseStoppedReadingProgress(item.id)
    latestProgressRef.current = { progress, positionOffset, positionLabel }
    const revision = ++progressRevisionRef.current
    setWorkspace((current) => {
      if (!current) return current
      if (
        current.state.progress === progress &&
        current.state.positionOffset === positionOffset &&
        current.state.positionLabel === positionLabel
      ) return current
      return {
        ...current,
        state: {
          ...current.state,
          progress,
          positionOffset,
          positionLabel,
          status: progress >= 0.98 ? 'read' : progress > 0 ? 'reading' : current.state.status,
        },
      }
    })
    if (progressTimerRef.current !== null) window.clearTimeout(progressTimerRef.current)
    progressTimerRef.current = window.setTimeout(() => {
      progressTimerRef.current = null
      if (readingScopeRef.current !== offlineQueueScope() || readingTtsSnapshot().itemId === item.id) return
      const isCurrent = () => revision === progressRevisionRef.current && readingScopeRef.current === offlineQueueScope()
      void saveReadingProgress(item.id, { progress, positionOffset, positionLabel }, { scope: readingScopeRef.current, isCurrent })
        .then(({ state }) => { if (isCurrent()) setWorkspace((current) => current?.itemId === item.id ? { ...current, state } : current) })
        .catch((reason) => { if (isCurrent()) setError(reason instanceof Error ? reason.message : String(reason)) })
    }, READING_PROGRESS_SAVE_DELAY_MS)
  }

  function handleReaderScroll() {
    if (progressFrameRef.current || tts.itemId === item.id && tts.status !== 'idle') return
    progressFrameRef.current = window.requestAnimationFrame(() => {
      progressFrameRef.current = 0
      const reader = readerRef.current
      if (!reader || restoredItemRef.current !== item.id || readingTtsSnapshot().itemId === item.id) return
      // 恢复位置产生的 scroll 不是用户的新阅读位置，不能覆盖未保存的朗读终点。
      if (restoredScrollTopRef.current !== null && Math.abs(reader.scrollTop - restoredScrollTopRef.current) < 1) return
      restoredScrollTopRef.current = null
      const maximum = Math.max(1, reader.scrollHeight - reader.clientHeight)
      const progress = Math.max(0, Math.min(1, reader.scrollTop / maximum))
      const positionOffset = Math.round(progress * item.value.length)
      scheduleProgressSave(progress, positionOffset, `正文 ${Math.round(progress * 100)}%`)
    })
  }

  const captureSelection = useStableEvent(() => {
    const reader = readerRef.current
    const next = reader ? selectedTextRange(reader) : null
    if (next) {
      if (next.startOffset !== selection?.startOffset || next.endOffset !== selection?.endOffset) {
        setSelection(next)
        setEditingAnnotation(null)
        setNoteDraft('')
      }
      return
    }
    // 在正文内部点空取消选区时收起工具条；焦点移向右侧批注框或工具栏时保留选区。
    if (selection && reader && typeof document !== 'undefined' && document.activeElement && reader.contains(document.activeElement)) {
      setSelection(null)
    }
  })

  // 移动浏览器通过原生选区手柄调整范围，不一定派发 mouseup 或 keyup。
  useEffect(() => {
    document.addEventListener('selectionchange', captureSelection)
    return () => document.removeEventListener('selectionchange', captureSelection)
  }, [captureSelection])

  function saveSelection(annotationType: ReadingAnnotationType) {
    if (!selection) {
      setError('请先在正文中选择内容')
      return
    }
    if (annotationType === 'note' && !noteDraft.trim()) {
      setError('请输入批注内容')
      setZenMode(false)
      window.requestAnimationFrame(() => noteEditorRef.current?.focus())
      return
    }
    runAction(async () => {
      const { annotation } = await backend.saveAnnotation(item.id, {
        annotationType,
        startOffset: selection.startOffset,
        endOffset: selection.endOffset,
        note: annotationType === 'note' ? noteDraft : '',
        color: highlightColor,
      })
      setWorkspace((current) => current ? {
        ...current,
        annotations: [...current.annotations, annotation].sort(annotationOrder),
      } : current)
      const selected = window.getSelection()
      if (selected?.anchorNode && readerRef.current?.contains(selected.anchorNode)) selected.removeAllRanges()
      setSelection(null)
      setNoteDraft('')
      setNotice(annotationType === 'note' ? '批注已保存' : '高亮已保存')
    })
  }

  function saveBookmark() {
    const positionOffset = latestProgressRef.current.positionOffset
    runAction(async () => {
      const { annotation } = await backend.saveAnnotation(item.id, {
        annotationType: 'bookmark',
        startOffset: positionOffset,
        endOffset: positionOffset,
        note: noteDraft,
        color: '',
      })
      setWorkspace((current) => current ? {
        ...current,
        annotations: [...current.annotations, annotation].sort(annotationOrder),
      } : current)
      setNoteDraft('')
      setNotice('书签已保存')
    })
  }

  function updateAnnotation() {
    if (!editingAnnotation) return
    runAction(async () => {
      const { annotation } = await backend.saveAnnotation(item.id, {
        id: editingAnnotation.id,
        annotationType: editingAnnotation.annotationType,
        startOffset: editingAnnotation.startOffset,
        endOffset: editingAnnotation.endOffset,
        note: noteDraft,
        color: editingAnnotation.color || highlightColor,
      })
      setWorkspace((current) => current ? {
        ...current,
        annotations: current.annotations.map((entry) => entry.id === annotation.id ? annotation : entry),
      } : current)
      setEditingAnnotation(null)
      setNoteDraft('')
      setNotice('标注已更新')
    })
  }

  function deleteAnnotation(annotation: ReadingAnnotation) {
    runAction(async () => {
      const result = await backend.deleteAnnotation(item.id, annotation.id)
      setWorkspace((current) => current ? {
        ...current,
        annotations: current.annotations.filter((entry) => entry.id !== annotation.id),
      } : current)
      if (editingAnnotation?.id === annotation.id) setEditingAnnotation(null)
      setNotice(result.message)
    })
  }

  function createMaterial(annotation: ReadingAnnotation) {
    runAction(async () => {
      const result = await backend.createMaterial(annotation.id, targetGroupId)
      setWorkspace((current) => current ? {
        ...current,
        annotations: current.annotations.map((entry) => entry.id === annotation.id
          ? { ...entry, createdMaterialItemId: result.itemId }
          : entry),
      } : current)
      setNotice(result.created ? `${result.message}，并已建立派生关系` : result.message)
    })
  }

  function createMemoryCard(annotation: ReadingAnnotation) {
    runAction(async () => {
      const result = await backend.createMemoryCard(annotation.id)
      setWorkspace((current) => current ? {
        ...current,
        annotations: current.annotations.map((entry) => entry.id === annotation.id
          ? { ...entry, createdHistoryId: result.historyId }
          : entry),
      } : current)
      setNotice(result.message)
    })
  }

  function changeStatus(status: ReadingStatus) {
    if (readingTtsSnapshot().itemId === item.id) stopReadingText()
    releaseStoppedReadingProgress(item.id)
    if (progressTimerRef.current !== null) window.clearTimeout(progressTimerRef.current)
    progressTimerRef.current = null
    progressRevisionRef.current += 1
    const progress = status === 'unread' ? 0 : status === 'read' ? 1 : Math.max(0.001, latestProgressRef.current.progress)
    const positionOffset = status === 'unread' ? 0 : status === 'read' ? item.value.length : latestProgressRef.current.positionOffset
    runAction(async () => {
      const { state } = await saveReadingProgress(item.id, { progress, positionOffset, positionLabel: `正文 ${Math.round(progress * 100)}%`, status }, { scope: readingScopeRef.current })
      setWorkspace((current) => current ? { ...current, state } : current)
      latestProgressRef.current = {
        progress: state.progress,
        positionOffset: state.positionOffset,
        positionLabel: state.positionLabel,
      }
      if (status === 'unread') scrollToReadingOffset(0)
      setNotice(`已标记为${readingStatusLabel(status)}`)
    })
  }

  async function generateInsights(force: boolean) {
    try {
      const itemId = item.id
      const insights = await backend.generateInsights(itemId, force)
      setWorkspace((current) => withReadingInsights(current, itemId, insights))
      if (force) setNotice('摘要与复习问题已重新生成')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    }
  }

  function startOrResumeSpeech() {
    if (tts.itemId === item.id && tts.status !== 'idle') {
      if (tts.status === 'paused') resumeReadingText()
      return
    }
    if (progressTimerRef.current !== null) window.clearTimeout(progressTimerRef.current)
    progressTimerRef.current = null
    progressRevisionRef.current += 1
    const offset = readingPlaybackPosition(item.id) ?? latestProgressRef.current.positionOffset
    playReadingText({
      itemId: item.id,
      text: item.value,
      title: item.title,
      startOffset: offset >= item.value.length ? 0 : offset,
      rate: speechRate,
      voiceUri,
    })
  }

  function updateSpeechConfig(nextRate: number, nextVoiceUri: string) {
    setSpeechRate(nextRate)
    setVoiceUri(nextVoiceUri)
    configureReadingVoice(nextRate, nextVoiceUri)
  }

  function scrollToReadingOffset(offset: number) {
    const reader = readerRef.current
    if (!reader) return
    const ratio = item.value.length ? Math.max(0, Math.min(1, offset / item.value.length)) : 0
    reader.scrollTop = ratio * Math.max(0, reader.scrollHeight - reader.clientHeight)
  }

  const annotationCount = workspace?.annotations.length ?? 0
  const annotationPages = Math.max(1, Math.ceil(annotationCount / ANNOTATION_PAGE_SIZE))
  const visibleAnnotationPage = Math.min(annotationPage.itemId === item.id ? annotationPage.page : 0, annotationPages - 1)

  if (!activeWorkspace) {
    return <div className="reading-workspace-loading" role="status">{error
      ? <><span role="alert">{error}</span><NativeButton className="native-action-button" type="button" onClick={() => void loadWorkspace()}>重试</NativeButton></>
      : <><LoaderCircle className="spin" size={18} />正在载入阅读进度…</>}</div>
  }

  return (
    <section className={zenMode ? 'reading-workspace is-zen' : 'reading-workspace'} aria-label="阅读工作区"
      data-dialog-escape={zenMode ? 'local' : undefined}
      onKeyDown={(event) => {
        if (!zenMode || event.key !== 'Escape' || !event.currentTarget.contains(event.target as Node)) return
        // 专注阅读先消费 Escape；输入法取消及重复键也不能冒泡关闭宿主详情。
        event.stopPropagation()
        if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || event.repeat) return
        event.preventDefault()
        setZenMode(false)
      }}>
      <div className={zenMode ? 'reading-main zen-focus-mode' : 'reading-main'}>
        <div className="reading-toolbar">
          <div className="reading-progress-copy">
            <strong>{Math.round((workspace?.state.progress ?? 0) * 100)}%</strong>
            <span>{workspace?.state.positionLabel || '尚未开始阅读'}</span>
          </div>
          <NativeSegmentedControl<ReadingStatus>
            label="阅读状态"
            value={workspace?.state.status ?? 'unread'}
            onChange={changeStatus}
            options={[
              { value: 'unread', label: '未读' },
              { value: 'reading', label: '阅读中' },
              { value: 'read', label: '已读' },
            ]}
          />
          <div className="reading-toolbar-actions">
          <NativeButton className="native-action-button" type="button" disabled={working} onClick={saveBookmark}>
            <Bookmark size={15} /><span>当前位置书签</span>
          </NativeButton>
          <NativeButton
            className={zenMode ? 'native-action-button active' : 'native-action-button'}
            type="button"
            aria-pressed={zenMode}
            title={zenMode ? '退出专注阅读（Esc）' : '只留正文，其余界面退场'}
            onClick={() => setZenMode((current) => !current)}
          >
            {zenMode ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            <span>{zenMode ? '退出专注' : '专注阅读'}</span>
          </NativeButton>
          </div>
        </div>

        {selection ? (
          <div className="reading-selection-tools" role="toolbar" aria-label="选中文本操作">
            <span title={selection.excerpt}>{selection.excerpt.slice(0, 90)}{selection.excerpt.length > 90 ? '…' : ''}</span>
            <NativeTextField
              className="reading-highlight-color"
              type="color"
              aria-label="高亮颜色"
              value={highlightColor}
              onChange={(event) => setHighlightColor(event.target.value)}
            />
            <NativeButton className="native-action-button" type="button" disabled={working} onClick={() => saveSelection('highlight')}>
              <Highlighter size={15} /><span>高亮</span>
            </NativeButton>
            <NativeButton className="native-action-button" type="button" disabled={working} onClick={() => saveSelection('note')}>
              <MessageSquareText size={15} /><span>保存批注</span>
            </NativeButton>
          </div>
        ) : null}

        <div
          className={['reading-document', ...readerTypographyClassNames(reader)].join(' ')}
          ref={readerRef}
          role="document"
          tabIndex={0}
          onScroll={handleReaderScroll}
          onMouseUp={captureSelection}
          onKeyUp={captureSelection}
        >
          {readingText}
        </div>
      </div>

      <aside className="reading-inspector">
        <section className="reading-inspector-card">
          <div className="reading-card-heading">
            <span><Volume2 size={16} /><strong>系统朗读</strong></span>
            <small>支持暂停、锁屏媒体控制及系统允许的后台播放</small>
          </div>
          {tts.supported ? (
            <>
              <div className="reading-tts-actions">
                <NativeButton className="native-action-button primary" type="button" onClick={startOrResumeSpeech}>
                  <Play size={15} /><span>{tts.itemId === item.id && tts.status === 'paused' ? '继续' : '朗读'}</span>
                </NativeButton>
                <NativeButton className="native-action-button" type="button" title="暂停朗读" onClick={pauseReadingText} disabled={tts.itemId !== item.id || tts.status !== 'playing'}>
                  <Pause size={15} /><span>暂停</span>
                </NativeButton>
                <NativeButton className="native-action-button" type="button" title="停止朗读" onClick={stopReadingText} disabled={tts.itemId !== item.id || tts.status === 'idle'}>
                  <Square size={14} /><span>停止</span>
                </NativeButton>
              </div>
              <div className="reading-field">
                <span>语速与声音</span>
                <div className="reading-tts-settings">
                <NativeMenu
                  aria-label="朗读速度"
                  value={`${speechRate}`}
                  onChange={(event) => updateSpeechConfig(Number(event.target.value), voiceUri)}
                >
                  {[0.75, 1, 1.25, 1.5, 2].map((rate) => <option value={rate} key={rate}>{rate}×</option>)}
                </NativeMenu>
                <NativeMenu
                  aria-label="朗读声音"
                  value={voiceUri}
                  onChange={(event) => updateSpeechConfig(speechRate, event.target.value)}
                >
                  <option value="">自动选择声音</option>
                  {visibleVoices.map((voice) => <option value={voice.voiceURI} key={voice.voiceURI}>{voice.name} · {voice.lang}</option>)}
                </NativeMenu>
                </div>
              </div>
              {voices.length > recommendedVoices.length ? (
                  <NativeButton className="native-action-button compact" type="button" aria-expanded={showAllVoices} onClick={() => setShowAllVoices((current) => !current)}>
                    {showAllVoices ? '收起声音' : `全部 ${voices.length} 个声音`}
                  </NativeButton>
              ) : null}
            </>
          ) : <small>当前系统或浏览器未提供语音合成功能。</small>}
        </section>

        <section className={selection || editingAnnotation ? 'reading-inspector-card' : 'reading-inspector-card reading-bookmark-note'}>
          <div className="reading-card-heading">
            <span><MessageSquareText size={16} /><strong>{editingAnnotation ? '编辑标注' : selection ? '新批注' : '书签备注'}</strong></span>
          </div>
          <NativeTextArea
            aria-label="批注与书签备注"
            ref={noteEditorRef}
            value={noteDraft}
            rows={selection || editingAnnotation ? 3 : 1}
            placeholder={selection || editingAnnotation ? '写下理解、疑问或关联…' : ''}
            onChange={(event) => setNoteDraft(event.target.value)}
          />
          {!selection && !editingAnnotation ? <small className="reading-empty-copy">可先填写备注，再保存当前位置书签</small> : null}
          {selection && !editingAnnotation ? (
            <NativeButton className="native-action-button primary" type="button" disabled={working || !noteDraft.trim()} onClick={() => saveSelection('note')}>
              <MessageSquareText size={15} /><span>保存批注</span>
            </NativeButton>
          ) : null}
          {editingAnnotation ? (
            <div className="button-row">
              <NativeButton className="native-action-button primary" type="button" disabled={working || (editingAnnotation.annotationType === 'note' && !noteDraft.trim())} onClick={updateAnnotation}>保存修改</NativeButton>
              <NativeButton className="native-action-button" type="button" disabled={working} onClick={() => {
                setEditingAnnotation(null)
                setNoteDraft('')
              }}>取消</NativeButton>
            </div>
          ) : null}
        </section>

        <section className="reading-inspector-card">
          <div className="reading-card-heading">
            <span><Highlighter size={16} /><strong>高亮、批注与书签 · {annotationCount} 条</strong></span>
          </div>
          <label className="reading-field">
            <span>素材目标</span>
            <NativeMenu
            aria-label="摘录创建素材的目标素材库"
            value={`${targetGroupId}`}
            onChange={(event) => setTargetGroupId(Number(event.target.value))}
          >
            {groups.map((group) => <option value={group.id} key={group.id}>{group.name}</option>)}
            </NativeMenu>
          </label>
          <div className="reading-annotation-list">
            {(workspace?.annotations ?? []).slice(
              visibleAnnotationPage * ANNOTATION_PAGE_SIZE,
              (visibleAnnotationPage + 1) * ANNOTATION_PAGE_SIZE,
            ).map((annotation) => (
              <article className="reading-annotation-row" key={annotation.id}>
                <NativeButton className="reading-annotation-content" type="button" onClick={() => scrollToReadingOffset(annotation.startOffset)}>
                  <strong>{readingAnnotationLabel(annotation.annotationType)}</strong>
                  <span>{annotation.excerpt || annotation.note || `位置 ${annotation.startOffset}`}</span>
                  {annotation.note && annotation.excerpt ? <small>{annotation.note}</small> : null}
                </NativeButton>
                <div className="reading-annotation-actions">
                  <NativeButton className="native-action-button" type="button" onClick={() => {
                    // 编辑已有标注时结束临时选区；再次选中相同文字应开始一条新批注。
                    const selected = window.getSelection()
      if (selected?.anchorNode && readerRef.current?.contains(selected.anchorNode)) selected.removeAllRanges()
                    setSelection(null)
                    setEditingAnnotation(annotation)
                    setNoteDraft(annotation.note)
                    setHighlightColor(annotation.color || defaultHighlightColor())
                  }}>编辑</NativeButton>
                  {annotation.excerpt || annotation.note ? (
                    <>
                      <NativeButton className={annotation.createdMaterialItemId ? 'native-action-button active' : 'native-action-button'} type="button" disabled={working} onClick={() => createMaterial(annotation)}>
                        {annotation.createdMaterialItemId ? '已建素材' : '建素材'}
                      </NativeButton>
                      <NativeButton className={annotation.createdHistoryId ? 'native-action-button active' : 'native-action-button'} type="button" disabled={working} onClick={() => createMemoryCard(annotation)}>
                        <Brain size={14} />{annotation.createdHistoryId ? '已建卡' : '学习卡'}
                      </NativeButton>
                    </>
                  ) : null}
                  <NativeButton className="native-icon-action danger" type="button" title="删除标注" disabled={working} onClick={() => deleteAnnotation(annotation)}>
                    <Trash2 size={14} />
                  </NativeButton>
                </div>
              </article>
            ))}
            {!workspace?.annotations.length ? <small className="reading-empty-copy">选择正文即可高亮或批注，也可以保存当前位置书签。</small> : null}
          </div>
          {annotationCount > ANNOTATION_PAGE_SIZE ? (
            <div className="button-row" aria-label="标注分页">
              <NativeButton className="native-action-button" type="button" disabled={visibleAnnotationPage <= 0} onClick={() => setAnnotationPage({ itemId: item.id, page: visibleAnnotationPage - 1 })}>上一页</NativeButton>
              <span>{visibleAnnotationPage + 1} / {annotationPages}</span>
              <NativeButton className="native-action-button" type="button" disabled={visibleAnnotationPage + 1 >= annotationPages} onClick={() => setAnnotationPage({ itemId: item.id, page: visibleAnnotationPage + 1 })}>下一页</NativeButton>
            </div>
          ) : null}
        </section>

        {related.length ? (
          <section className="reading-inspector-card">
            <div className="reading-card-heading">
              <span><strong>关联素材</strong></span>
              <small>{related.length} 条</small>
            </div>
            <div className="reading-annotation-list">
              {related.slice(0, 8).map((relation) => {
                const node = relation.sourceItemId === item.id ? relation.target : relation.source
                return (
                  <article className="reading-annotation-row" key={relation.id}>
                    <NativeButton
                      className="reading-annotation-content"
                      type="button"
                      disabled={!onOpenRelatedMaterial}
                      onClick={() => onOpenRelatedMaterial?.({
                        ...item,
                        id: node.id,
                        groupId: node.groupId,
                        itemType: node.itemType,
                        title: node.title,
                        value: node.valuePreview,
                      } as MaterialItem)}
                    >
                      <strong>{nodeLabel(node)}</strong>
                      <small>{relation.sourceItemId === item.id || relation.type.symmetric ? relation.type.forwardName : relation.type.reverseName} · {node.groupName}</small>
                    </NativeButton>
                  </article>
                )
              })}
            </div>
          </section>
        ) : null}

        <section className="reading-inspector-card">
          <div className="reading-card-heading has-action">
            <span><Brain size={16} /><strong>摘要与复习问题</strong></span>
            <NativeButton className="native-icon-action" type="button" title="重新生成" disabled={working} onClick={() => void generateInsights(true)}>
              <RefreshCw size={14} />
            </NativeButton>
          </div>
          {workspace?.state.summary ? <p className="reading-summary">{workspace.state.summary}</p> : <small>摘要正在首次生成，或正文过短无需摘要。</small>}
          {workspace?.state.reviewQuestions.length ? (
            <ol className="reading-review-questions">
              {workspace.state.reviewQuestions.map((question) => <li key={question}>{question}</li>)}
            </ol>
          ) : null}
        </section>

        {notice ? <div className="reading-notice" role="status">{notice}</div> : null}
        {error ? <div className="reading-error" role="alert">{error}<NativeButton className="native-action-button" type="button" onClick={() => void loadWorkspace()}>重试</NativeButton></div> : null}
      </aside>
    </section>
  )
}

function selectedTextRange(container: HTMLElement): SelectedTextRange | null {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount !== 1 || selection.isCollapsed) return null
  const range = selection.getRangeAt(0)
  if (!container.contains(range.commonAncestorContainer)) return null
  const prefix = range.cloneRange()
  prefix.selectNodeContents(container)
  prefix.setEnd(range.startContainer, range.startOffset)
  const startOffset = prefix.toString().length
  const excerpt = range.toString()
  if (!excerpt.trim()) return null
  return { startOffset, endOffset: startOffset + excerpt.length, excerpt }
}

function safeHighlightStyle(color: string, backdrop: string) {
  const tone = highlightTextTone(color, backdrop)
  return tone ? {
    backgroundColor: color,
    color: tone === 'dark' ? 'var(--apple-contrast-ink)' : 'var(--apple-paper)',
  } : undefined
}

function annotationOrder(left: ReadingAnnotation, right: ReadingAnnotation) {
  return left.startOffset - right.startOffset || left.id - right.id
}

function readingAnnotationLabel(type: ReadingAnnotationType) {
  return { highlight: '高亮', note: '批注', bookmark: '书签' }[type]
}

function readingStatusLabel(status: ReadingStatus) {
  return { unread: '未读', reading: '阅读中', read: '已读' }[status]
}
