import {
  BarChart3,
  Bell,
  BookOpen,
  Brain,
  CalendarDays,
  Check,
  Clock3,
  Copy,
  Database,
  Download,
  FileText,
  History,
  ImagePlus,
  Layers,
  ListPlus,
  Maximize2,
  Pencil,
  Pin,
  Play,
  Plus,
  Quote,
  RefreshCw,
  Save,
  Search,
  Settings,
  Shuffle,
  Trash2,
  Upload,
  Undo2,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import {
  callBackend,
  clearAccessToken,
  downloadTextFileFromBrowser,
  isBrowserRuntime,
  pickTextFileFromBrowser,
  saveAccessToken,
} from './backend'

type DbConfig = {
  host: string
  port: number
  user: string
  password: string
  database: string
}

type ConnectionStatus = {
  ok: boolean
  message: string
}

type AppSettings = {
  defaultGroupId: number | null
  defaultAllowRepeat: boolean
  defaultOutputFormat: ExtendedOutputFormat
  autoDeduplicate: boolean
  includeIndex: boolean
  theme: string
  language: string
  memoryEnabled: boolean
  memoryAutoAddHistory: boolean
  memoryNotifyTime: string
  memoryMaxDailyReviews: number
  memoryDesiredRetention: number
}

type MaterialGroup = {
  id: number
  name: string
  createdAt: string
  updatedAt: string
  itemCount: number
}

type MaterialItem = {
  id: number
  groupId: number
  itemType: 'text' | 'image' | 'gallery' | 'mixed'
  title: string | null
  value: string
  enabled: boolean
  weight: number
  contentHash: string | null
  assetCount: number
  createdAt: string
  updatedAt: string
}

type MaterialAsset = {
  id: number
  itemId: number
  fileName: string
  mimeType: string
  fileSize: number
  sortOrder: number
  dataUrl: string | null
}

type MaterialDetail = {
  item: MaterialItem
  assets: MaterialAsset[]
}

type QuoteGroup = {
  id: number
  name: string
  createdAt: string
  updatedAt: string
  itemCount: number
}

type QuoteItem = {
  id: number
  groupId: number
  value: string
  enabled: boolean
  weight: number
  pinned: boolean
  createdAt: string
  updatedAt: string
}

type GenerationHistory = {
  id: number
  groupId: number | null
  groupName: string | null
  sourceLabel: string | null
  countRequested: number
  allowRepeat: boolean
  outputFormat: ExtendedOutputFormat
  includeIndex: boolean
  hasMedia: boolean
  resultPreview: string
  resultLength: number
  createdAt: string
}

type MediaHistoryItem = {
  itemId: number
  itemType: MaterialItem['itemType']
  title: string | null
  text: string
  assetIds: number[]
}

type MediaHistoryPayload = {
  version: number
  sequence: number[]
  items: Record<string, MediaHistoryItem>
}

type HistoryResultDetail = {
  text: string
  payload: MediaHistoryPayload | null
  assets: MaterialAsset[]
}

type SaveGenerationHistoryResult = {
  historyId: number
  data: AppData
}

type GenerationPreset = {
  id: number
  name: string
  countRequested: number
  allowRepeat: boolean
  outputFormat: ExtendedOutputFormat
  outputTemplate: string
  includeIndex: boolean
  createdAt: string
  updatedAt: string
}

type MemorySummary = {
  totalPlans: number
  totalReviews: number
  reviewedCount: number
  pendingCount: number
  dueCount: number
  overdueCount: number
  todayDueCount: number
  leechCount: number
  recallRate: number
  completionRate: number
  shouldNotify: boolean
  notificationDate: string
  notificationText: string
}

type MemoryReview = {
  id: number
  planId: number
  historyId: number
  stage: number
  intervalMinutes: number
  intervalLabel: string
  dueAt: string
  status: 'pending' | 'reviewed' | 'skipped' | 'postponed'
  reviewedAt: string | null
  postponedUntil: string | null
  effectiveDueAt: string
  groupId: number | null
  groupName: string | null
  sourceLabel: string | null
  countRequested: number
  outputFormat: ExtendedOutputFormat
  includeIndex: boolean
  memoryState: 'learning' | 'review' | 'relearning'
  difficulty: number
  stabilityDays: number
  desiredRetention: number
  reviewCount: number
  lapseCount: number
  algorithmVersion: string
  retrievability: number
  rating: MemoryRating | null
  resultPreview: string
  resultLength: number
  historyCreatedAt: string
}

type MemoryDayCount = {
  date: string
  count: number
}

type MemoryData = {
  summary: MemorySummary
  dueReviews: MemoryReview[]
  upcomingReviews: MemoryReview[]
  dayCounts: MemoryDayCount[]
}

type AppData = {
  dbConfig: DbConfig
  status: ConnectionStatus
  settings: AppSettings
  groups: MaterialGroup[]
  activeGroupId: number | null
  items: MaterialItem[]
  history: GenerationHistory[]
  presets: GenerationPreset[]
  quoteGroups: QuoteGroup[]
  quoteItems: QuoteItem[]
  memory: MemoryData
}

type MutationResult = {
  message: string
  data: AppData
}

type LastSave = {
  groupId: number
  itemIds: number[]
  values: string[]
}

type MaterialInputMode = 'lines' | 'complex'

type ComplexMaterialDraft = {
  id: string
  title: string
  text: string
  images: File[]
}

type ComplexMaterialPayload = {
  title: string
  text: string
  images: Array<{
    fileName: string
    mimeType: string
    dataBase64: string
  }>
}

type ResultSource = {
  historyId: number | null
  label: string
}

type ImportResult = {
  fileName: string
  content: string
}

type OutputFormat = 'lines' | 'comma' | 'space' | 'tab' | 'table'
type ExtendedOutputFormat = OutputFormat | 'template'
type RightTab = 'generator' | 'mysql' | 'history' | 'memory'
type MobileView = 'groups' | 'materials' | RightTab
type AccessState = 'checking' | 'locked' | 'unlocked'
type MemoryRating = 'again' | 'hard' | 'good' | 'easy'

type AccessStatus = {
  required: boolean
  authenticated: boolean
}

type AccessVerification = {
  token: string
  message: string
}

type BackupData = {
  version: number
  exportedAt: string
  defaultGroupName: string | null
  settings: AppSettings
  groups: Array<{
    name: string
    items: Array<{
      backupId?: string
      itemType?: string
      title?: string | null
      value?: string
      enabled?: boolean
      weight?: number
      contentHash?: string | null
      assets?: Array<{
        fileName: string
        mimeType: string
        fileSize?: number
        contentHash?: string | null
        sortOrder?: number
        dataBase64: string
      }>
    }>
  }>
  history: Array<{
    groupName: string | null
    sourceLabel?: string | null
    countRequested: number
    allowRepeat: boolean
    outputFormat: ExtendedOutputFormat
    outputTemplate?: string
    includeIndex: boolean
    result: string
    resultItemKeys?: string[]
    createdAt: string
  }>
  presets?: GenerationPreset[]
}

const DEFAULT_DB_CONFIG: DbConfig = {
  host: '127.0.0.1',
  port: 3306,
  user: 'root',
  password: '',
  database: 'random_token_studio',
}

const OUTPUT_FORMATS: Array<{ value: ExtendedOutputFormat; label: string }> = [
  { value: 'lines', label: '逐行' },
  { value: 'comma', label: '逗号' },
  { value: 'space', label: '空格' },
  { value: 'tab', label: '制表符' },
  { value: 'table', label: '表格' },
  { value: 'template', label: '模板' },
]

const SAMPLE_TEXT = [
  '1',
  '2',
  '3',
  '1.1',
  '1.2',
  '1.3.1',
  '第一',
  '第二',
  '第三',
  '第三点一',
  'first',
  'second',
].join('\n')

const MAX_GENERATION_COUNT = 10000
const MEDIA_RESULT_PAGE_SIZE = 100
const DEFAULT_TEMPLATE = '{序号}. {内容}'
const MEMORY_REVIEW_PAGE_SIZE = 300
const MEMORY_NOTICE_KEY = 'random-token-studio-memory-notice-date'

function App() {
  const [data, setData] = useState<AppData | null>(null)
  const [dbConfig, setDbConfig] = useState<DbConfig>(DEFAULT_DB_CONFIG)
  const [selectedGroupId, setSelectedGroupId] = useState<number | null>(null)
  const [newGroupName, setNewGroupName] = useState('')
  const [renamingGroupId, setRenamingGroupId] = useState<number | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [pendingDeleteGroup, setPendingDeleteGroup] = useState<MaterialGroup | null>(null)
  const [pendingBatchDeleteIds, setPendingBatchDeleteIds] = useState<number[]>([])
  const [pendingClearGroup, setPendingClearGroup] = useState<MaterialGroup | null>(null)
  const [quoteManagerOpen, setQuoteManagerOpen] = useState(false)
  const [selectedQuoteGroupId, setSelectedQuoteGroupId] = useState<number | null>(null)
  const [newQuoteGroupName, setNewQuoteGroupName] = useState('')
  const [renamingQuoteGroupId, setRenamingQuoteGroupId] = useState<number | null>(null)
  const [renameQuoteGroupValue, setRenameQuoteGroupValue] = useState('')
  const [quoteInput, setQuoteInput] = useState('')
  const [quoteSearchTerm, setQuoteSearchTerm] = useState('')
  const [currentQuoteId, setCurrentQuoteId] = useState<number | null>(null)
  const [editingQuoteId, setEditingQuoteId] = useState<number | null>(null)
  const [editingQuoteValue, setEditingQuoteValue] = useState('')
  const [editingQuoteWeight, setEditingQuoteWeight] = useState(1)
  const [materialInputMode, setMaterialInputMode] = useState<MaterialInputMode>('lines')
  const [bulkInput, setBulkInput] = useState(SAMPLE_TEXT)
  const [complexTitle, setComplexTitle] = useState('')
  const [complexText, setComplexText] = useState('')
  const [complexSeparator, setComplexSeparator] = useState('---')
  const [complexImages, setComplexImages] = useState<File[]>([])
  const [complexDrafts, setComplexDrafts] = useState<ComplexMaterialDraft[]>([])
  const [isDraggingImages, setIsDraggingImages] = useState(false)
  const [complexEditorItem, setComplexEditorItem] = useState<MaterialItem | null>(null)
  const [complexEditorAssets, setComplexEditorAssets] = useState<MaterialAsset[]>([])
  const [complexEditorNewImages, setComplexEditorNewImages] = useState<File[]>([])
  const [complexEditorTitle, setComplexEditorTitle] = useState('')
  const [complexEditorText, setComplexEditorText] = useState('')
  const [complexEditorEnabled, setComplexEditorEnabled] = useState(true)
  const [complexEditorWeight, setComplexEditorWeight] = useState(1)
  const [complexEditorLoading, setComplexEditorLoading] = useState(false)
  const [isDraggingEditorImages, setIsDraggingEditorImages] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [editingItemId, setEditingItemId] = useState<number | null>(null)
  const [editingValue, setEditingValue] = useState('')
  const [editingWeight, setEditingWeight] = useState(1)
  const [selectedItemIds, setSelectedItemIds] = useState<Set<number>>(() => new Set())
  const [moveTargetGroupId, setMoveTargetGroupId] = useState<number | null>(null)
  const [lastSave, setLastSave] = useState<LastSave | null>(null)
  const [generationCount, setGenerationCount] = useState(100)
  const [allowRepeat, setAllowRepeat] = useState(true)
  const [includeIndex, setIncludeIndex] = useState(false)
  const [autoDeduplicate, setAutoDeduplicate] = useState(true)
  const [outputFormat, setOutputFormat] = useState<ExtendedOutputFormat>('lines')
  const [outputTemplate, setOutputTemplate] = useState(DEFAULT_TEMPLATE)
  const [useMixedGroups, setUseMixedGroups] = useState(false)
  const [groupRatios, setGroupRatios] = useState<Record<number, number>>({})
  const [resultText, setResultText] = useState('')
  const [resultCount, setResultCount] = useState(0)
  const [resultDisplayFormat, setResultDisplayFormat] = useState<ExtendedOutputFormat>('lines')
  const [resultDisplayIncludeIndex, setResultDisplayIncludeIndex] = useState(false)
  const [resultMediaPayload, setResultMediaPayload] = useState<MediaHistoryPayload | null>(null)
  const [resultMediaAssets, setResultMediaAssets] = useState<MaterialAsset[]>([])
  const [resultMediaVisibleLimit, setResultMediaVisibleLimit] = useState(MEDIA_RESULT_PAGE_SIZE)
  const [resultSource, setResultSource] = useState<ResultSource | null>(null)
  const [isResultFullscreen, setIsResultFullscreen] = useState(false)
  const [rightTab, setRightTab] = useState<RightTab>('generator')
  const [mobileView, setMobileView] = useState<MobileView>('generator')
  const [accessState, setAccessState] = useState<AccessState>(
    isBrowserRuntime() ? 'checking' : 'unlocked',
  )
  const [accessPassword, setAccessPassword] = useState('')
  const [selectedPresetId, setSelectedPresetId] = useState<number | null>(null)
  const [presetName, setPresetName] = useState('')
  const [memoryTimeline, setMemoryTimeline] = useState<MemoryReview[]>([])
  const [memoryTimelineTitle, setMemoryTimelineTitle] = useState('')
  const [memoryActionNotice, setMemoryActionNotice] = useState('')
  const [activeMemoryReview, setActiveMemoryReview] = useState<MemoryReview | null>(null)
  const [memoryReviewText, setMemoryReviewText] = useState('')
  const [memoryAnswerVisible, setMemoryAnswerVisible] = useState(false)
  const [memoryStudyError, setMemoryStudyError] = useState('')
  const [memoryReviewVisibleLimit, setMemoryReviewVisibleLimit] = useState(MEMORY_REVIEW_PAGE_SIZE)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const resultRef = useRef<HTMLTextAreaElement | null>(null)
  const complexImageInputRef = useRef<HTMLInputElement | null>(null)
  const complexEditorImageInputRef = useRef<HTMLInputElement | null>(null)
  const complexDraftGroupRef = useRef<number | null>(null)
  const bulkInputGroupRef = useRef<number | null>(null)
  const bulkInputSnapshotRef = useRef(SAMPLE_TEXT)
  const autoLoadedHistoryIdRef = useRef<number | null>(null)
  const browserMode = isBrowserRuntime()
  const browserAddress = typeof window === 'undefined' ? '' : window.location.origin

  const applyData = useCallback((next: AppData) => {
    const groupChanged = bulkInputGroupRef.current !== next.activeGroupId
    const nextBulkInput = materialsTextForGroup(next.items, next.activeGroupId)
    bulkInputGroupRef.current = next.activeGroupId
    setBulkInput((current) => {
      if (!groupChanged && current !== bulkInputSnapshotRef.current && current !== SAMPLE_TEXT) {
        return current
      }
      bulkInputSnapshotRef.current = nextBulkInput
      return nextBulkInput
    })
    setData(next)
    setDbConfig(next.dbConfig)
    setAutoDeduplicate(next.settings.autoDeduplicate)
    setAllowRepeat(next.settings.defaultAllowRepeat)
    setIncludeIndex(next.settings.includeIndex)
    setOutputFormat(next.settings.defaultOutputFormat)
    setSelectedGroupId(next.activeGroupId)
    setSelectedItemIds(new Set())
    setMoveTargetGroupId(null)
    setGroupRatios((current) => {
      const nextRatios = { ...current }
      next.groups.forEach((group) => {
        nextRatios[group.id] ??= 1
      })
      return nextRatios
    })
    setSelectedQuoteGroupId((current) => {
      if (current && next.quoteGroups.some((group) => group.id === current)) {
        return current
      }
      return next.quoteGroups[0]?.id ?? null
    })
  }, [])

  const loadDataForGroup = useCallback(async (groupId: number | null) => {
    try {
      const next = await callBackend<AppData>('load_app_data', { groupId })
      applyData(next)
    } catch (error) {
      setNotice(errorMessage(error))
    }
  }, [applyData])

  useEffect(() => {
    if (!browserMode) {
      return
    }

    let cancelled = false
    callBackend<AccessStatus>('access_status')
      .then((status) => {
        if (cancelled) return
        setAccessState(!status.required || status.authenticated ? 'unlocked' : 'locked')
      })
      .catch((error) => {
        if (cancelled) return
        clearAccessToken()
        setAccessState('locked')
        setNotice(errorMessage(error))
      })

    return () => {
      cancelled = true
    }
  }, [browserMode])

  useEffect(() => {
    if (accessState !== 'unlocked') return
    const timer = window.setTimeout(() => {
      loadDataForGroup(null)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [accessState, loadDataForGroup])

  useEffect(() => {
    if (complexDraftGroupRef.current === selectedGroupId) return
    complexDraftGroupRef.current = selectedGroupId
    setComplexTitle('')
    setComplexText('')
    setComplexImages([])
    setComplexDrafts([])
    setIsDraggingImages(false)
    setComplexEditorItem(null)
  }, [selectedGroupId])

  useEffect(() => {
    if (!isResultFullscreen && !activeMemoryReview && !complexEditorItem) return

    const previousOverflow = document.body.style.overflow
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsResultFullscreen(false)
        setActiveMemoryReview(null)
        setMemoryReviewText('')
        setMemoryAnswerVisible(false)
        setMemoryStudyError('')
        setMemoryReviewVisibleLimit(MEMORY_REVIEW_PAGE_SIZE)
        setComplexEditorItem(null)
      }
    }

    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', handleKeyDown)

    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [activeMemoryReview, complexEditorItem, isResultFullscreen])

  useEffect(() => {
    if (!data?.status.ok || resultText.trim()) return
    const latestHistory = data.history[0]
    if (!latestHistory || autoLoadedHistoryIdRef.current === latestHistory.id) return

    let cancelled = false
    autoLoadedHistoryIdRef.current = latestHistory.id
    callBackend<HistoryResultDetail>('load_history_detail', { id: latestHistory.id })
      .then((detail) => {
        if (cancelled || resultText.trim()) return
        applyHistoryDetail(latestHistory, detail)
        setResultSource({
          historyId: latestHistory.id,
          label: `上次历史：${historySourceName(latestHistory)} · ${latestHistory.createdAt}`,
        })
      })
      .catch((error) => {
        if (!cancelled) {
          setNotice(`历史记录加载失败：${errorMessage(error)}`)
        }
      })

    return () => {
      cancelled = true
    }
  }, [data?.history, data?.status.ok, resultText])

  useEffect(() => {
    const summary = data?.memory.summary
    if (!summary?.shouldNotify || !summary.notificationDate || !summary.notificationText) return
    if (window.localStorage.getItem(MEMORY_NOTICE_KEY) === summary.notificationDate) return
    window.localStorage.setItem(MEMORY_NOTICE_KEY, summary.notificationDate)
    setNotice(summary.notificationText)
  }, [data?.memory.summary])

  useEffect(() => {
    if (accessState !== 'unlocked' || !data?.status.ok) return
    const timer = window.setInterval(() => {
      loadDataForGroup(selectedGroupId)
    }, 60_000)
    return () => window.clearInterval(timer)
  }, [accessState, data?.status.ok, loadDataForGroup, selectedGroupId])

  async function runAction(action: () => Promise<void>) {
    setBusy(true)
    try {
      await action()
    } catch (error) {
      setNotice(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  const selectedGroup = useMemo(
    () => data?.groups.find((group) => group.id === selectedGroupId) ?? null,
    [data?.groups, selectedGroupId],
  )

  const currentItems = useMemo(() => {
    if (!data || selectedGroupId === null) return []
    return data.items.filter((item) => item.groupId === selectedGroupId)
  }, [data, selectedGroupId])

  const filteredItems = useMemo(() => {
    const keyword = searchTerm.trim().toLowerCase()
    if (!keyword) return currentItems
    return currentItems.filter(
      (item) =>
        item.value.toLowerCase().includes(keyword) ||
        item.title?.toLowerCase().includes(keyword) ||
        materialTypeLabel(item).toLowerCase().includes(keyword),
    )
  }, [currentItems, searchTerm])

  const enabledItems = useMemo(
    () => currentItems.filter((item) => item.enabled),
    [currentItems],
  )

  const availableUniqueValueCount = useMemo(
    () => new Set(enabledItems.map((item) => item.value)).size,
    [enabledItems],
  )

  const activeMixedGroupIds = useMemo(() => {
    if (!data) return []
    return data.groups
      .filter((group) => normalizedWeight(groupRatios[group.id] ?? 1) > 0)
      .map((group) => group.id)
  }, [data, groupRatios])

  const selectedPreset = useMemo(
    () => data?.presets.find((preset) => preset.id === selectedPresetId) ?? null,
    [data?.presets, selectedPresetId],
  )

  const selectedQuoteGroup = useMemo(
    () => data?.quoteGroups.find((group) => group.id === selectedQuoteGroupId) ?? null,
    [data?.quoteGroups, selectedQuoteGroupId],
  )

  const quoteItemsForGroup = useMemo(() => {
    if (!data || selectedQuoteGroupId === null) return []
    return data.quoteItems.filter((item) => item.groupId === selectedQuoteGroupId)
  }, [data, selectedQuoteGroupId])

  const enabledQuoteItems = useMemo(
    () => quoteItemsForGroup.filter((item) => item.enabled && item.value.trim()),
    [quoteItemsForGroup],
  )

  const filteredQuoteItems = useMemo(() => {
    const keyword = quoteSearchTerm.trim().toLowerCase()
    if (!keyword) return quoteItemsForGroup
    return quoteItemsForGroup.filter((item) => item.value.toLowerCase().includes(keyword))
  }, [quoteItemsForGroup, quoteSearchTerm])

  const currentQuote = useMemo(
    () => data?.quoteItems.find((item) => item.id === currentQuoteId) ?? null,
    [currentQuoteId, data?.quoteItems],
  )

  const fullscreenItems = useMemo(
    () => parseResultForFullscreen(resultText, resultDisplayFormat, resultDisplayIncludeIndex),
    [resultText, resultDisplayFormat, resultDisplayIncludeIndex],
  )

  const memorySummary = data?.memory.summary
  const maxMemoryDayCount = useMemo(
    () => Math.max(1, ...(data?.memory.dayCounts.map((day) => day.count) ?? [0])),
    [data?.memory.dayCounts],
  )
  const memoryReviewItems = useMemo(() => {
    if (!activeMemoryReview || !memoryAnswerVisible) return []
    return parseResultForFullscreen(
      memoryReviewText,
      activeMemoryReview.outputFormat,
      activeMemoryReview.includeIndex,
    )
  }, [activeMemoryReview, memoryAnswerVisible, memoryReviewText])
  const visibleMemoryReviewItems = useMemo(
    () => memoryReviewItems.slice(0, memoryReviewVisibleLimit),
    [memoryReviewItems, memoryReviewVisibleLimit],
  )
  const hiddenMemoryReviewCount = Math.max(
    0,
    memoryReviewItems.length - visibleMemoryReviewItems.length,
  )

  useEffect(() => {
    if (!enabledQuoteItems.length) {
      setCurrentQuoteId(null)
      return
    }
    if (currentQuoteId && enabledQuoteItems.some((item) => item.id === currentQuoteId)) {
      return
    }
    const pinnedQuote = enabledQuoteItems.find((item) => item.pinned)
    setCurrentQuoteId((pinnedQuote ?? weightedPick(enabledQuoteItems)).id)
  }, [currentQuoteId, enabledQuoteItems])

  const statusOk = data?.status.ok ?? false
  const hasMediaResult = Boolean(resultMediaPayload && resultMediaAssets.length)
  const resultMediaTotal = resultMediaPayload?.sequence.length ?? 0
  const visibleResultMediaCount = Math.min(resultMediaVisibleLimit, resultMediaTotal)

  function clearResultMedia() {
    setResultMediaPayload(null)
    setResultMediaAssets([])
    setResultMediaVisibleLimit(MEDIA_RESULT_PAGE_SIZE)
  }

  function applyHistoryDetail(entry: GenerationHistory, detail: HistoryResultDetail, fullscreen = false) {
    const hasMedia = Boolean(detail.payload && detail.assets.length)
    setResultText(detail.text)
    setResultCount(countResultRows(detail.text, entry.outputFormat, entry.includeIndex))
    setResultDisplayFormat(entry.outputFormat)
    setResultDisplayIncludeIndex(entry.includeIndex)
    setResultMediaPayload(hasMedia ? detail.payload : null)
    setResultMediaAssets(hasMedia ? detail.assets : [])
    setResultMediaVisibleLimit(MEDIA_RESULT_PAGE_SIZE)
    setResultSource({
      historyId: entry.id,
      label: `历史记录：${historySourceName(entry)} · ${entry.createdAt}`,
    })
    if (fullscreen) setIsResultFullscreen(true)
  }

  async function refreshData() {
    await loadDataForGroup(selectedGroupId)
  }

  function updateResultText(text: string) {
    clearResultMedia()
    setResultText(text)
    setResultCount(countResultRows(text, resultDisplayFormat, resultDisplayIncludeIndex))
    setResultSource(null)
  }

  async function initializeDb() {
    await runAction(async () => {
      const next = await callBackend<AppData>('initialize_database', { config: dbConfig })
      applyData(next)
      setNotice('MySQL 已准备好')
    })
  }

  async function testDb() {
    await runAction(async () => {
      const status = await callBackend<ConnectionStatus>('test_connection', { config: dbConfig })
      setNotice(status.message)
    })
  }

  async function persistSettings(partial: Partial<AppSettings>) {
    if (!data?.status.ok) return
    const nextSettings: AppSettings = {
      ...data.settings,
      autoDeduplicate,
      defaultAllowRepeat: allowRepeat,
      defaultOutputFormat: outputFormat,
      includeIndex,
      defaultGroupId: selectedGroupId,
      ...partial,
    }
    try {
      const next = await callBackend<AppData>('save_app_settings', { settings: nextSettings })
      applyData(next)
    } catch (error) {
      setNotice(errorMessage(error))
    }
  }

  async function createGroup() {
    if (!newGroupName.trim()) return
    await runAction(async () => {
      const result = await callBackend<MutationResult>('create_group', { name: newGroupName })
      setNewGroupName('')
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function renameGroup() {
    if (renamingGroupId === null || !renameValue.trim()) return
    await runAction(async () => {
      const result = await callBackend<MutationResult>('rename_group', {
        id: renamingGroupId,
        name: renameValue,
      })
      setRenamingGroupId(null)
      setRenameValue('')
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function confirmDeleteGroup() {
    if (!pendingDeleteGroup) return
    await runAction(async () => {
      const result = await callBackend<MutationResult>('delete_group', { id: pendingDeleteGroup.id })
      setPendingDeleteGroup(null)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function addMaterials() {
    if (selectedGroupId === null) {
      setNotice('请先选择素材库')
      return
    }

    const lines = parseMaterialLines(bulkInput)
    if (!lines.length) {
      setNotice('没有可保存的素材')
      return
    }

    const existingValues = new Set(currentItems.map((item) => item.value))
    const seenInInput = new Set<string>()
    const duplicateValues: string[] = []
    const duplicateValueSet = new Set<string>()
    const valuesToSave: string[] = []

    for (const line of lines) {
      if (existingValues.has(line) || seenInInput.has(line)) {
        if (!duplicateValueSet.has(line)) {
          duplicateValueSet.add(line)
          duplicateValues.push(line)
        }
        continue
      }
      seenInInput.add(line)
      valuesToSave.push(line)
    }

    if (!valuesToSave.length) {
      setNotice(formatSaveNotice(0, duplicateValues))
      return
    }

    const previousItemIds = new Set(currentItems.map((item) => item.id))
    const activeGroupId = selectedGroupId

    await runAction(async () => {
      const result = await callBackend<MutationResult>('add_items', {
        groupId: activeGroupId,
        rawText: valuesToSave.join('\n'),
        autoDeduplicate: true,
      })
      const insertedItems = result.data.items.filter(
        (item) => item.groupId === activeGroupId && !previousItemIds.has(item.id),
      )
      if (insertedItems.length) {
        setLastSave({
          groupId: activeGroupId,
          itemIds: insertedItems.map((item) => item.id),
          values: insertedItems.map((item) => item.value),
        })
      }
      bulkInputSnapshotRef.current = bulkInput
      applyData(result.data)
      setNotice(formatSaveNotice(insertedItems.length || valuesToSave.length, duplicateValues))
    })
  }

  function addComplexImages(files: File[]) {
    const { accepted, warning } = validateMaterialImages(files)
    if (warning) setNotice(warning)

    setComplexImages((current) => {
      const next = [...current]
      const existing = new Set(
        current.map((file) => `${file.name}:${file.size}:${file.lastModified}`),
      )
      for (const file of accepted) {
        const key = `${file.name}:${file.size}:${file.lastModified}`
        if (!existing.has(key) && next.length < 30) {
          existing.add(key)
          next.push(file)
        }
      }
      if (accepted.length && next.length >= 30) {
        setNotice('单条素材最多选择 30 张图片')
      }
      return next
    })
  }

  function closeComplexMaterialEditor() {
    setComplexEditorItem(null)
    setComplexEditorAssets([])
    setComplexEditorNewImages([])
    setComplexEditorTitle('')
    setComplexEditorText('')
    setComplexEditorEnabled(true)
    setComplexEditorWeight(1)
    setComplexEditorLoading(false)
    setIsDraggingEditorImages(false)
  }

  async function openComplexMaterialEditor(item: MaterialItem) {
    setComplexEditorItem(item)
    setComplexEditorAssets([])
    setComplexEditorNewImages([])
    setComplexEditorTitle(item.title ?? '')
    setComplexEditorText(item.itemType === 'text' ? item.value : '')
    setComplexEditorEnabled(item.enabled)
    setComplexEditorWeight(normalizedWeight(item.weight))
    setComplexEditorLoading(true)
    try {
      const detail = await callBackend<MaterialDetail>('get_material_detail', { id: item.id })
      setComplexEditorItem(detail.item)
      setComplexEditorAssets(detail.assets)
      setComplexEditorTitle(detail.item.title ?? '')
      setComplexEditorText(detail.item.itemType === 'image' || detail.item.itemType === 'gallery' ? '' : detail.item.value)
      setComplexEditorEnabled(detail.item.enabled)
      setComplexEditorWeight(normalizedWeight(detail.item.weight))
    } catch (error) {
      closeComplexMaterialEditor()
      setNotice(errorMessage(error))
    } finally {
      setComplexEditorLoading(false)
    }
  }

  function addComplexEditorImages(files: File[]) {
    const { accepted, warning } = validateMaterialImages(files)
    if (warning) setNotice(warning)
    setComplexEditorNewImages((current) => {
      const available = Math.max(0, 30 - complexEditorAssets.length)
      const next = [...current]
      const existing = new Set(
        current.map((file) => `${file.name}:${file.size}:${file.lastModified}`),
      )
      for (const file of accepted) {
        const key = `${file.name}:${file.size}:${file.lastModified}`
        if (!existing.has(key) && next.length < available) {
          existing.add(key)
          next.push(file)
        }
      }
      if (accepted.length && next.length >= available) {
        setNotice('单条素材最多保留 30 张图片')
      }
      return next
    })
  }

  async function saveComplexMaterialEditor() {
    if (!complexEditorItem) return
    if (!complexEditorText.trim() && !complexEditorAssets.length && !complexEditorNewImages.length) {
      setNotice('素材必须包含文本或图片')
      return
    }

    const itemId = complexEditorItem.id
    await runAction(async () => {
      const newImages = await materialImagePayloads(complexEditorNewImages)
      const result = await callBackend<MutationResult>('update_complex_item', {
        id: itemId,
        title: complexEditorTitle,
        text: complexEditorText,
        enabled: complexEditorEnabled,
        weight: normalizedWeight(complexEditorWeight),
        keepAssetIds: complexEditorAssets.map((asset) => asset.id),
        newImages,
        autoDeduplicate,
      })
      closeComplexMaterialEditor()
      applyData(result.data)
      setNotice(result.message)
    })
  }

  function addCurrentComplexDraft() {
    const text = complexText.trim()
    if (!text && !complexImages.length) {
      setNotice('请输入文本或选择图片')
      return
    }
    if (complexDrafts.length >= 100) {
      setNotice('一次最多保存 100 条复杂素材')
      return
    }

    setComplexDrafts((current) => [
      ...current,
      {
        id: randomId(),
        title: complexTitle.trim(),
        text,
        images: complexImages,
      },
    ])
    setComplexTitle('')
    setComplexText('')
    setComplexImages([])
    setNotice('已加入待保存列表')
  }

  function splitComplexTextIntoDrafts() {
    const separator = complexSeparator
    if (!separator) {
      setNotice('请输入分隔符')
      return
    }
    if (complexImages.length) {
      setNotice('批量拆分文本时请先将当前图片组加入待保存列表')
      return
    }

    const blocks = complexText
      .split(separator)
      .map((block) => block.trim())
      .filter(Boolean)
    if (!blocks.length) {
      setNotice('没有可以拆分的文本块')
      return
    }
    if (complexDrafts.length + blocks.length > 100) {
      setNotice('一次最多保存 100 条复杂素材')
      return
    }

    setComplexDrafts((current) => [
      ...current,
      ...blocks.map((text) => ({
        id: randomId(),
        title: blocks.length === 1 ? complexTitle.trim() : '',
        text,
        images: [],
      })),
    ])
    setComplexTitle('')
    setComplexText('')
    setNotice(`已加入 ${blocks.length} 条文本块`)
  }

  async function saveComplexMaterials() {
    if (selectedGroupId === null) {
      setNotice('请先选择素材库')
      return
    }
    if (!complexDrafts.length) {
      setNotice('请先把素材加入待保存列表')
      return
    }

    const activeGroupId = selectedGroupId
    await runAction(async () => {
      const entries: ComplexMaterialPayload[] = await Promise.all(
        complexDrafts.map(async (draft) => ({
          title: draft.title,
          text: draft.text,
          images: await materialImagePayloads(draft.images),
        })),
      )
      const result = await callBackend<MutationResult>('add_complex_items', {
        groupId: activeGroupId,
        entries,
        autoDeduplicate,
      })
      setLastSave(null)
      setComplexDrafts([])
      setComplexTitle('')
      setComplexText('')
      setComplexImages([])
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function undoLastSave() {
    if (!lastSave?.itemIds.length) return
    await runAction(async () => {
      const result = await callBackend<MutationResult>('batch_delete_items', {
        ids: lastSave.itemIds,
        groupId: lastSave.groupId,
      })
      setLastSave(null)
      bulkInputSnapshotRef.current = bulkInput
      applyData(result.data)
      setNotice(`已撤回上次保存，删除 ${lastSave.itemIds.length} 条素材`)
    })
  }

  async function importText() {
    await runAction(async () => {
      const imported = browserMode
        ? await pickTextFileFromBrowser()
        : await callBackend<ImportResult | null>('import_text_file')
      if (!imported) return
      setBulkInput(imported.content)
      setNotice(`已载入 ${imported.fileName}`)
    })
  }

  async function saveItem(id: number, enabled: boolean) {
    if (!editingValue.trim()) return
    await runAction(async () => {
      const result = await callBackend<MutationResult>('update_item', {
        id,
        value: editingValue,
        enabled,
        weight: normalizedWeight(editingWeight),
      })
      setEditingItemId(null)
      setEditingValue('')
      setEditingWeight(1)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function toggleItem(item: MaterialItem) {
    await runAction(async () => {
      const result = await callBackend<MutationResult>('update_item', {
        id: item.id,
        value: item.value,
        enabled: !item.enabled,
        weight: item.weight,
      })
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function deleteItem(item: MaterialItem) {
    await runAction(async () => {
      const result = await callBackend<MutationResult>('delete_item', { id: item.id })
      applyData(result.data)
      setNotice(result.message)
    })
  }

  function toggleSelectItem(id: number) {
    setSelectedItemIds((current) => {
      const next = new Set(current)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  function selectAllFilteredItems() {
    setSelectedItemIds(new Set(filteredItems.map((item) => item.id)))
  }

  async function batchUpdateItems(enabled: boolean) {
    const ids = [...selectedItemIds]
    if (!ids.length) return
    await runAction(async () => {
      const result = await callBackend<MutationResult>('batch_update_items', {
        ids,
        enabled,
        groupId: selectedGroupId,
      })
      setSelectedItemIds(new Set())
      applyData(result.data)
      setNotice(result.message)
    })
  }

  function requestBatchDeleteItems() {
    const ids = [...selectedItemIds]
    if (!ids.length) return
    setPendingBatchDeleteIds(ids)
  }

  async function confirmBatchDeleteItems() {
    const ids = pendingBatchDeleteIds
    if (!ids.length) return
    await runAction(async () => {
      const result = await callBackend<MutationResult>('batch_delete_items', {
        ids,
        groupId: selectedGroupId,
      })
      setPendingBatchDeleteIds([])
      setSelectedItemIds(new Set())
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function moveSelectedItems() {
    const ids = [...selectedItemIds]
    if (!ids.length || moveTargetGroupId === null) return
    await runAction(async () => {
      const result = await callBackend<MutationResult>('move_items', {
        ids,
        targetGroupId: moveTargetGroupId,
        groupId: selectedGroupId,
      })
      setSelectedItemIds(new Set())
      applyData(result.data)
      setNotice(result.message)
    })
  }

  function requestClearGroupItems() {
    if (selectedGroupId === null) return
    if (selectedItemIds.size) {
      requestBatchDeleteItems()
      return
    }
    if (selectedGroup) {
      setPendingClearGroup(selectedGroup)
    }
  }

  async function confirmClearGroupItems() {
    if (!pendingClearGroup) return
    await runAction(async () => {
      const result = await callBackend<MutationResult>('clear_group_items', {
        groupId: pendingClearGroup.id,
      })
      setPendingClearGroup(null)
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function generate() {
    const count = Math.max(1, Math.floor(Number.isFinite(generationCount) ? generationCount : 1))
    if (count > MAX_GENERATION_COUNT) {
      setNotice(`生成数量不能超过 ${MAX_GENERATION_COUNT} 条`)
      return
    }

    await runAction(async () => {
      let sourceItems = enabledItems
      let sourceGroupId: number | null = selectedGroupId

      if (useMixedGroups) {
        if (activeMixedGroupIds.length === 0) {
          setNotice('请至少设置一个素材库比例')
          return
        }
        sourceItems = await callBackend<MaterialItem[]>('load_items_for_groups', {
          groupIds: activeMixedGroupIds,
        })
        sourceGroupId = null
      }

      const weightedPool = buildWeightedPool(sourceItems, useMixedGroups ? groupRatios : undefined)
      if (weightedPool.length === 0) {
        setNotice(useMixedGroups ? '混合素材库没有可用素材' : '当前素材库没有可用素材')
        return
      }

      const uniqueWeightedItems = aggregateWeightedMaterials(weightedPool)
      if (!allowRepeat && count > uniqueWeightedItems.length) {
        setNotice(`不重复模式最多生成 ${uniqueWeightedItems.length} 条`)
        return
      }

      const selections = allowRepeat
        ? Array.from({ length: count }, () => weightedPick(weightedPool))
        : weightedSampleWithoutRepeat(uniqueWeightedItems, count)
      const values = selections.map((selection) => selection.value)
      const resultItemIds = selections.map((selection) => selection.item.id)

      const text = formatResult(values, outputFormat, includeIndex, outputTemplate)
      clearResultMedia()
      setResultText(text)
      setResultCount(values.length)
      setResultDisplayFormat(outputFormat)
      setResultDisplayIncludeIndex(includeIndex)
      setResultSource({
        historyId: null,
        label: `本次生成：${useMixedGroups ? '混合素材库' : selectedGroup?.name ?? '当前素材库'}`,
      })
      setNotice(`已生成 ${values.length} 条`)

      if (statusOk) {
        try {
          const saved = await callBackend<SaveGenerationHistoryResult>('save_generation_history', {
            groupId: sourceGroupId,
            sourceLabel: useMixedGroups ? '混合素材库' : null,
            countRequested: count,
            allowRepeat,
            outputFormat,
            includeIndex,
            result: text,
            resultItemIds,
          })
          applyData(saved.data)
          setResultSource({
            historyId: saved.historyId,
            label: `本次生成：${useMixedGroups ? '混合素材库' : selectedGroup?.name ?? '当前素材库'}`,
          })
          if (selections.some((selection) => selection.item.assetCount > 0)) {
            const detail = await callBackend<HistoryResultDetail>('load_history_detail', {
              id: saved.historyId,
            })
            setResultMediaPayload(detail.payload)
            setResultMediaAssets(detail.assets)
            setResultMediaVisibleLimit(MEDIA_RESULT_PAGE_SIZE)
          }
        } catch (error) {
          setNotice(`已生成，历史保存失败：${errorMessage(error)}`)
        }
      }
    })
  }

  async function copyResult(text = resultText) {
    if (!text.trim()) return
    try {
      await navigator.clipboard.writeText(text)
      setNotice('已复制')
    } catch {
      copyTextWithTemporaryTextarea(text)
      setNotice('已复制')
    }
  }

  async function exportResult(text = resultText) {
    if (!text.trim()) return
    const fileName = `random-results-${dateStamp()}.txt`
    if (browserMode) {
      const exportedName = downloadTextFileFromBrowser(fileName, text)
      setNotice(`已下载：${exportedName}`)
      return
    }

    await runAction(async () => {
      const exportedPath = await callBackend<string | null>('export_text_file', {
        fileName,
        content: text,
      })
      if (exportedPath) {
        setNotice(`已导出：${exportedPath}`)
      }
    })
  }

  async function deleteHistory(id: number) {
    await runAction(async () => {
      const next = await callBackend<AppData>('delete_history', { id, groupId: selectedGroupId })
      applyData(next)
      if (resultSource?.historyId === id) {
        clearResultMedia()
        setResultSource(null)
      }
      setNotice('历史记录已删除')
    })
  }

  async function clearHistory() {
    if (!window.confirm('清空全部历史记录？')) return
    await runAction(async () => {
      const next = await callBackend<AppData>('clear_history', { groupId: selectedGroupId })
      applyData(next)
      clearResultMedia()
      setResultSource(null)
      setNotice('历史记录已清空')
    })
  }

  async function verifyAccess() {
    if (!accessPassword.trim()) {
      setNotice('请输入手机访问密码')
      return
    }
    await runAction(async () => {
      const result = await callBackend<AccessVerification>('verify_access', {
        password: accessPassword,
      })
      saveAccessToken(result.token)
      setAccessPassword('')
      setAccessState('unlocked')
      setNotice(result.message)
    })
  }

  function applyPreset(preset: GenerationPreset) {
    setSelectedPresetId(preset.id)
    setPresetName(preset.name)
    setGenerationCount(preset.countRequested)
    setAllowRepeat(preset.allowRepeat)
    setOutputFormat(preset.outputFormat)
    setOutputTemplate(preset.outputTemplate || DEFAULT_TEMPLATE)
    setIncludeIndex(preset.includeIndex)
    persistSettings({
      defaultAllowRepeat: preset.allowRepeat,
      defaultOutputFormat: preset.outputFormat,
      includeIndex: preset.includeIndex,
    })
    setNotice(`已应用规则预设：${preset.name}`)
  }

  async function savePreset() {
    const name = presetName.trim()
    if (!name) {
      setNotice('请输入预设名称')
      return
    }
    await runAction(async () => {
      const result = await callBackend<MutationResult>('save_preset', {
        name,
        countRequested: generationCount,
        allowRepeat,
        outputFormat,
        outputTemplate,
        includeIndex,
        groupId: selectedGroupId,
      })
      applyData(result.data)
      const nextPreset = result.data.presets.find((preset) => preset.name === name)
      setSelectedPresetId(nextPreset?.id ?? null)
      setNotice(result.message)
    })
  }

  async function deletePreset() {
    if (!selectedPreset) {
      setNotice('请先选择规则预设')
      return
    }
    if (!window.confirm(`删除规则预设「${selectedPreset.name}」？`)) return
    await runAction(async () => {
      const result = await callBackend<MutationResult>('delete_preset', {
        id: selectedPreset.id,
        groupId: selectedGroupId,
      })
      setSelectedPresetId(null)
      setPresetName('')
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function loadHistoryResult(entry: GenerationHistory) {
    return callBackend<string>('load_history_result', { id: entry.id })
  }

  async function loadHistoryDetail(entry: GenerationHistory) {
    return callBackend<HistoryResultDetail>('load_history_detail', { id: entry.id })
  }

  async function copyHistory(entry: GenerationHistory) {
    await runAction(async () => {
      const text = await loadHistoryResult(entry)
      await copyResult(text)
    })
  }

  async function exportHistory(entry: GenerationHistory) {
    await runAction(async () => {
      const text = await loadHistoryResult(entry)
      await exportResult(text)
    })
  }

  async function openHistory(entry: GenerationHistory) {
    await runAction(async () => {
      const detail = await loadHistoryDetail(entry)
      applyHistoryDetail(entry, detail, true)
      setNotice('已加载历史详情')
    })
  }

  async function beginMemoryReview(review: MemoryReview) {
    await runAction(async () => {
      const text = await callBackend<string>('load_history_result', { id: review.historyId })
      setActiveMemoryReview(review)
      setMemoryReviewText(text)
      setMemoryAnswerVisible(false)
      setMemoryStudyError('')
      setMemoryReviewVisibleLimit(MEMORY_REVIEW_PAGE_SIZE)
      setNotice('请先主动回忆，再显示内容')
    })
  }

  function closeMemoryReview() {
    setActiveMemoryReview(null)
    setMemoryReviewText('')
    setMemoryAnswerVisible(false)
    setMemoryStudyError('')
    setMemoryReviewVisibleLimit(MEMORY_REVIEW_PAGE_SIZE)
  }

  async function rateMemoryReview(rating: MemoryRating) {
    if (!activeMemoryReview || !memoryAnswerVisible || busy) return
    setBusy(true)
    setMemoryStudyError('')
    try {
      const result = await callBackend<MutationResult>('rate_memory_review', {
        id: activeMemoryReview.id,
        rating,
        requestId: randomId(),
        groupId: selectedGroupId,
      })
      applyData(result.data)
      closeMemoryReview()
      setMemoryActionNotice(result.message)
      setNotice(result.message)
    } catch (error) {
      const message = errorMessage(error)
      setMemoryStudyError(message)
      setNotice(message)
    } finally {
      setBusy(false)
    }
  }

  async function undoLastMemoryReview() {
    await runAction(async () => {
      const result = await callBackend<MutationResult>('undo_last_memory_review', {
        groupId: selectedGroupId,
      })
      applyData(result.data)
      setMemoryActionNotice(result.message)
      setNotice(result.message)
    })
  }

  async function updateMemoryReview(review: MemoryReview, status: MemoryReview['status']) {
    const postponedUntil =
      status === 'postponed' ? nextMemoryNotifyDateTime(data?.settings.memoryNotifyTime) : null
    await runAction(async () => {
      const result = await callBackend<MutationResult>('update_memory_review_status', {
        id: review.id,
        status,
        postponedUntil,
        groupId: selectedGroupId,
      })
      applyData(result.data)
      const message =
        status === 'postponed' && postponedUntil
          ? `已推迟到 ${postponedUntil.slice(0, 16)} 复习`
          : result.message
      setMemoryActionNotice(message)
      setNotice(message)
    })
  }

  async function backfillMemory() {
    await runAction(async () => {
      const result = await callBackend<MutationResult>('backfill_memory_plans', {
        groupId: selectedGroupId,
      })
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function loadMemoryTimeline(review: MemoryReview) {
    await runAction(async () => {
      const timeline = await callBackend<MemoryReview[]>('load_memory_timeline', {
        historyId: review.historyId,
      })
      setMemoryTimeline(timeline)
      setMemoryTimelineTitle(`${memorySourceName(review)} · ${review.historyCreatedAt}`)
    })
  }

  async function exportBackup() {
    await runAction(async () => {
      const backup = await callBackend<BackupData>('create_backup')
      const content = JSON.stringify(backup, null, 2)
      const fileName = `random-token-backup-${dateStamp()}.json`

      if (browserMode) {
        const exportedName = downloadTextFileFromBrowser(fileName, content)
        setNotice(`已下载备份：${exportedName}`)
        return
      }

      const exportedPath = await callBackend<string | null>('export_text_file', {
        fileName,
        content,
      })
      if (exportedPath) {
        setNotice(`已导出备份：${exportedPath}`)
      }
    })
  }

  async function importBackup() {
    if (!window.confirm('导入备份会覆盖当前素材库、素材、历史和设置，是否继续？')) return

    await runAction(async () => {
      const imported = browserMode
        ? await pickTextFileFromBrowser('.json,application/json,text/plain')
        : await callBackend<ImportResult | null>('import_text_file')
      if (!imported) return

      let backup: BackupData
      try {
        backup = JSON.parse(imported.content) as BackupData
      } catch {
        throw new Error('备份文件格式不正确')
      }

      const result = await callBackend<MutationResult>('restore_backup', { backup })
      applyData(result.data)
      setNotice(result.message)
    })
  }

  function refreshQuote(forceRandom = true) {
    if (!enabledQuoteItems.length) {
      setNotice('当前语录库没有可用语录')
      return
    }
    const pinnedQuotes = forceRandom ? [] : enabledQuoteItems.filter((item) => item.pinned)
    const pool = pinnedQuotes.length ? pinnedQuotes : enabledQuoteItems
    setCurrentQuoteId(weightedPick(pool).id)
  }

  async function copyCurrentQuote() {
    if (!currentQuote?.value.trim()) return
    await copyResult(currentQuote.value)
  }

  async function createQuoteGroup() {
    const name = newQuoteGroupName.trim()
    if (!name) return
    await runAction(async () => {
      const result = await callBackend<MutationResult>('create_quote_group', {
        name,
        materialGroupId: selectedGroupId,
      })
      setNewQuoteGroupName('')
      applyData(result.data)
      const nextGroup = result.data.quoteGroups.find((group) => group.name === name)
      setSelectedQuoteGroupId(nextGroup?.id ?? result.data.quoteGroups[0]?.id ?? null)
      setNotice(result.message)
    })
  }

  async function renameQuoteGroup() {
    if (renamingQuoteGroupId === null || !renameQuoteGroupValue.trim()) return
    await runAction(async () => {
      const result = await callBackend<MutationResult>('rename_quote_group', {
        id: renamingQuoteGroupId,
        name: renameQuoteGroupValue,
        materialGroupId: selectedGroupId,
      })
      setRenamingQuoteGroupId(null)
      setRenameQuoteGroupValue('')
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function deleteQuoteGroup(group: QuoteGroup) {
    await runAction(async () => {
      const result = await callBackend<MutationResult>('delete_quote_group', {
        id: group.id,
        materialGroupId: selectedGroupId,
      })
      if (selectedQuoteGroupId === group.id) {
        const fallback = result.data.quoteGroups.find((item) => item.id !== group.id)
        setSelectedQuoteGroupId(fallback?.id ?? result.data.quoteGroups[0]?.id ?? null)
      }
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function addQuotes() {
    if (selectedQuoteGroupId === null) {
      setNotice('请先选择语录库')
      return
    }
    const lines = parseMaterialLines(quoteInput)
    if (!lines.length) {
      setNotice('没有可保存的语录')
      return
    }

    const existingValues = new Set(quoteItemsForGroup.map((item) => item.value))
    const seenInInput = new Set<string>()
    const duplicateValues: string[] = []
    const duplicateValueSet = new Set<string>()
    const valuesToSave: string[] = []

    for (const line of lines) {
      if (existingValues.has(line) || seenInInput.has(line)) {
        if (!duplicateValueSet.has(line)) {
          duplicateValueSet.add(line)
          duplicateValues.push(line)
        }
        continue
      }
      seenInInput.add(line)
      valuesToSave.push(line)
    }

    if (!valuesToSave.length) {
      setNotice(formatQuoteSaveNotice(0, duplicateValues))
      return
    }

    await runAction(async () => {
      const result = await callBackend<MutationResult>('add_quotes', {
        groupId: selectedQuoteGroupId,
        rawText: valuesToSave.join('\n'),
        autoDeduplicate: true,
        materialGroupId: selectedGroupId,
      })
      setQuoteInput('')
      applyData(result.data)
      setNotice(formatQuoteSaveNotice(valuesToSave.length, duplicateValues))
    })
  }

  async function updateQuoteItem(quote: QuoteItem, partial: Partial<QuoteItem>) {
    await runAction(async () => {
      const result = await callBackend<MutationResult>('update_quote', {
        id: quote.id,
        value: partial.value ?? quote.value,
        enabled: partial.enabled ?? quote.enabled,
        weight: partial.weight ?? quote.weight,
        pinned: partial.pinned ?? quote.pinned,
        materialGroupId: selectedGroupId,
      })
      applyData(result.data)
      setNotice(result.message)
    })
  }

  function startEditQuote(quote: QuoteItem) {
    setEditingQuoteId(quote.id)
    setEditingQuoteValue(quote.value)
    setEditingQuoteWeight(quote.weight)
  }

  async function saveEditingQuote(quote: QuoteItem) {
    if (!editingQuoteValue.trim()) return
    await updateQuoteItem(quote, {
      value: editingQuoteValue,
      weight: editingQuoteWeight,
    })
    setEditingQuoteId(null)
    setEditingQuoteValue('')
    setEditingQuoteWeight(1)
  }

  async function deleteQuoteItem(quote: QuoteItem) {
    await runAction(async () => {
      const result = await callBackend<MutationResult>('delete_quote', {
        id: quote.id,
        materialGroupId: selectedGroupId,
      })
      if (currentQuoteId === quote.id) {
        setCurrentQuoteId(null)
      }
      applyData(result.data)
      setNotice(result.message)
    })
  }

  async function exportQuoteGroup() {
    if (!selectedQuoteGroup || !quoteItemsForGroup.length) {
      setNotice('当前语录库没有可导出的语录')
      return
    }
    const content = quoteItemsForGroup
      .slice()
      .reverse()
      .map((item) => item.value)
      .join('\n')
    const fileName = `quotes-${selectedQuoteGroup.name}-${dateStamp()}.txt`
    if (browserMode) {
      const exportedName = downloadTextFileFromBrowser(fileName, content)
      setNotice(`已下载语录：${exportedName}`)
      return
    }

    await runAction(async () => {
      const exportedPath = await callBackend<string | null>('export_text_file', {
        fileName,
        content,
      })
      if (exportedPath) {
        setNotice(`已导出语录：${exportedPath}`)
      }
    })
  }

  function showMobileView(view: MobileView) {
    setMobileView(view)
    if (view === 'generator' || view === 'mysql' || view === 'history' || view === 'memory') {
      setRightTab(view)
    }
  }

  if (browserMode && accessState !== 'unlocked') {
    return (
      <main className="app-shell access-shell">
        <section className="access-card">
          <div>
            <span className="eyebrow">手机访问</span>
            <h1>随机文本抽取器</h1>
            <p>
              {accessState === 'checking'
                ? '正在检查访问状态'
                : '请输入电脑终端显示的访问密码'}
            </p>
          </div>

          {accessState === 'locked' ? (
            <>
              <input
                type="password"
                value={accessPassword}
                onChange={(event) => setAccessPassword(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') verifyAccess()
                }}
                placeholder="访问密码"
                autoFocus
              />
              <button className="generate-button" onClick={verifyAccess} disabled={busy}>
                <Play size={18} fill="currentColor" />
                <span>进入</span>
              </button>
            </>
          ) : null}

          {notice ? <div className="access-notice">{notice}</div> : null}
        </section>
      </main>
    )
  }

  return (
    <main className={`app-shell mobile-view-${mobileView}`}>
      <header className="topbar">
        <div>
          <h1>随机文本抽取器</h1>
          <div className={statusOk ? 'status status-ok' : 'status status-bad'}>
            <Database size={15} />
            <span>{data?.status.message ?? '正在读取配置'}</span>
          </div>
        </div>
        <section className="quote-widget" aria-label="随机语录">
          <Quote size={18} />
          <div className="quote-widget-body">
            <span>{selectedQuoteGroup?.name ?? '语录库'}</span>
            <strong>{currentQuote?.value ?? '暂无语录，点击管理添加'}</strong>
          </div>
          <select
            value={selectedQuoteGroupId ?? ''}
            onChange={(event) => {
              setSelectedQuoteGroupId(Number(event.target.value) || null)
              setCurrentQuoteId(null)
            }}
            disabled={!statusOk || busy || !data?.quoteGroups.length}
            title="选择语录库"
          >
            {data?.quoteGroups.length ? (
              data.quoteGroups.map((group) => (
                <option value={group.id} key={group.id}>
                  {group.name}
                </option>
              ))
            ) : (
              <option value="">暂无语录库</option>
            )}
          </select>
          <button
            className="icon-button"
            title="随机刷新语录"
            onClick={() => refreshQuote(true)}
            disabled={!statusOk || busy || !enabledQuoteItems.length}
          >
            <RefreshCw size={17} />
          </button>
          <button
            className="icon-button"
            title="复制当前语录"
            onClick={copyCurrentQuote}
            disabled={!currentQuote}
          >
            <Copy size={17} />
          </button>
          <button
            className="icon-button"
            title="管理语录库"
            onClick={() => setQuoteManagerOpen(true)}
            disabled={!statusOk || busy}
          >
            <BookOpen size={17} />
          </button>
        </section>
        <div className="topbar-actions">
          <button className="icon-button" title="刷新" onClick={refreshData} disabled={busy}>
            <RefreshCw size={18} />
          </button>
          <button
            className="text-button"
            onClick={() => showMobileView('mysql')}
            disabled={busy}
          >
            <Settings size={17} />
            <span>MySQL</span>
          </button>
        </div>
      </header>

      {notice ? (
        <div className="notice">
          <span>{notice}</span>
          <button className="icon-button quiet" title="关闭" onClick={() => setNotice('')}>
            <X size={16} />
          </button>
        </div>
      ) : null}

      <nav className="mobile-nav" aria-label="手机页面">
        <button
          className={mobileView === 'groups' ? 'mobile-nav-item active' : 'mobile-nav-item'}
          onClick={() => showMobileView('groups')}
        >
          <Layers size={18} />
          <span>素材库</span>
        </button>
        <button
          className={mobileView === 'materials' ? 'mobile-nav-item active' : 'mobile-nav-item'}
          onClick={() => showMobileView('materials')}
        >
          <FileText size={18} />
          <span>素材</span>
        </button>
        <button
          className={mobileView === 'generator' ? 'mobile-nav-item active' : 'mobile-nav-item'}
          onClick={() => showMobileView('generator')}
        >
          <Shuffle size={18} />
          <span>生成</span>
        </button>
        <button
          className={mobileView === 'history' ? 'mobile-nav-item active' : 'mobile-nav-item'}
          onClick={() => showMobileView('history')}
        >
          <History size={18} />
          <span>历史</span>
        </button>
        <button
          className={mobileView === 'memory' ? 'mobile-nav-item active' : 'mobile-nav-item'}
          onClick={() => showMobileView('memory')}
        >
          <Brain size={18} />
          <span>记忆</span>
        </button>
        <button
          className={mobileView === 'mysql' ? 'mobile-nav-item active' : 'mobile-nav-item'}
          onClick={() => showMobileView('mysql')}
        >
          <Database size={18} />
          <span>MySQL</span>
        </button>
      </nav>

      <section className="workspace">
        <aside className="panel group-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">素材库</span>
              <strong>{data?.groups.length ?? 0}</strong>
            </div>
            <Layers size={18} />
          </div>

          <div className="group-create">
            <input
              value={newGroupName}
              onChange={(event) => setNewGroupName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') createGroup()
              }}
              placeholder="新素材库"
              disabled={!statusOk || busy}
            />
            <button className="icon-button primary" title="新增素材库" onClick={createGroup}>
              <Plus size={18} />
            </button>
          </div>

          <div className="group-list">
            {data?.groups.map((group) => (
              <div
                className={group.id === selectedGroupId ? 'group-row active' : 'group-row'}
                key={group.id}
              >
                {renamingGroupId === group.id ? (
                  <input
                    className="inline-input"
                    value={renameValue}
                    onChange={(event) => setRenameValue(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') renameGroup()
                      if (event.key === 'Escape') setRenamingGroupId(null)
                    }}
                    autoFocus
                  />
                ) : (
                  <button
                    className="group-main"
                    onClick={() => {
                      setSelectedGroupId(group.id)
                      persistSettings({ defaultGroupId: group.id })
                    }}
                  >
                    <span>{group.name}</span>
                    <small>{group.itemCount}</small>
                  </button>
                )}

                <div className="row-actions">
                  {renamingGroupId === group.id ? (
                    <>
                      <button className="icon-button compact" title="保存" onClick={renameGroup}>
                        <Check size={15} />
                      </button>
                      <button
                        className="icon-button compact"
                        title="取消"
                        onClick={() => setRenamingGroupId(null)}
                      >
                        <X size={15} />
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        className="icon-button compact"
                        title="重命名"
                        onClick={() => {
                          setRenamingGroupId(group.id)
                          setRenameValue(group.name)
                        }}
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        className="icon-button compact danger"
                        title="删除"
                        disabled={busy}
                        onClick={() => setPendingDeleteGroup(group)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </aside>

        <section className="panel material-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">素材内容</span>
              <strong>{selectedGroup?.name ?? '未连接'}</strong>
            </div>
            <div className="stat-strip">
              <span>{currentItems.length} 条</span>
              <span>{enabledItems.length} 可用</span>
            </div>
          </div>

          <div className="bulk-area">
            <div className="material-input-tabs" role="tablist" aria-label="素材添加方式">
              <button
                className={materialInputMode === 'lines' ? 'active' : ''}
                onClick={() => setMaterialInputMode('lines')}
                type="button"
              >
                <ListPlus size={16} />
                <span>按行添加</span>
              </button>
              <button
                className={materialInputMode === 'complex' ? 'active' : ''}
                onClick={() => setMaterialInputMode('complex')}
                type="button"
              >
                <ImagePlus size={16} />
                <span>复杂素材</span>
              </button>
            </div>

            {materialInputMode === 'lines' ? (
              <>
                <textarea
                  value={bulkInput}
                  onChange={(event) => setBulkInput(event.target.value)}
                  spellCheck={false}
                  disabled={!statusOk || busy}
                />
                <div className="toolbar split">
                  <label className="toggle">
                    <input
                      type="checkbox"
                      checked={autoDeduplicate}
                      onChange={(event) => {
                        setAutoDeduplicate(event.target.checked)
                        persistSettings({ autoDeduplicate: event.target.checked })
                      }}
                    />
                    <span>自动去重</span>
                  </label>
                  <div className="button-row">
                    <button className="text-button" onClick={importText} disabled={!statusOk || busy}>
                      <Upload size={17} />
                      <span>导入</span>
                    </button>
                    {lastSave?.groupId === selectedGroupId && lastSave.itemIds.length ? (
                      <button
                        className="text-button"
                        onClick={undoLastSave}
                        disabled={!statusOk || busy}
                        title={`撤回上次新增的 ${lastSave.itemIds.length} 条素材`}
                      >
                        <Undo2 size={17} />
                        <span>撤回保存</span>
                      </button>
                    ) : null}
                    <button
                      className="text-button primary"
                      onClick={addMaterials}
                      disabled={!statusOk || busy}
                    >
                      <Save size={17} />
                      <span>保存</span>
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="complex-material-editor">
                <input
                  value={complexTitle}
                  onChange={(event) => setComplexTitle(event.target.value)}
                  placeholder="素材标题，可不填"
                  maxLength={200}
                  disabled={!statusOk || busy}
                />
                <textarea
                  value={complexText}
                  onChange={(event) => setComplexText(event.target.value)}
                  placeholder="输入任意格式、多行文本；这里的内容可以作为一条完整素材"
                  spellCheck={false}
                  disabled={!statusOk || busy}
                />

                <div className="complex-split-row">
                  <input
                    value={complexSeparator}
                    onChange={(event) => setComplexSeparator(event.target.value)}
                    placeholder="分隔符"
                    disabled={!statusOk || busy}
                  />
                  <button
                    className="text-button"
                    onClick={splitComplexTextIntoDrafts}
                    disabled={!statusOk || busy || !complexText.trim()}
                  >
                    <ListPlus size={17} />
                    <span>按分隔符拆分加入</span>
                  </button>
                </div>

                <div
                  className={isDraggingImages ? 'image-drop-zone dragging' : 'image-drop-zone'}
                  onDragEnter={(event) => {
                    event.preventDefault()
                    setIsDraggingImages(true)
                  }}
                  onDragOver={(event) => event.preventDefault()}
                  onDragLeave={(event) => {
                    event.preventDefault()
                    if (event.currentTarget === event.target) setIsDraggingImages(false)
                  }}
                  onDrop={(event) => {
                    event.preventDefault()
                    setIsDraggingImages(false)
                    addComplexImages(Array.from(event.dataTransfer.files))
                  }}
                >
                  <ImagePlus size={22} />
                  <span>拖拽图片到这里，或从电脑/手机相册选择多张图片</span>
                  <button
                    className="text-button"
                    type="button"
                    onClick={() => complexImageInputRef.current?.click()}
                    disabled={!statusOk || busy}
                  >
                    <ImagePlus size={17} />
                    <span>选择图片</span>
                  </button>
                  <input
                    ref={complexImageInputRef}
                    className="visually-hidden"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    multiple
                    onChange={(event) => {
                      addComplexImages(Array.from(event.target.files ?? []))
                      event.target.value = ''
                    }}
                  />
                </div>

                {complexImages.length ? (
                  <div className="selected-image-list">
                    {complexImages.map((file, index) => (
                      <div key={`${file.name}-${file.size}-${file.lastModified}`}>
                        <span>{file.name}</span>
                        <small>{formatFileSize(file.size)}</small>
                        <button
                          className="icon-button compact danger"
                          title="移除图片"
                          onClick={() =>
                            setComplexImages((current) =>
                              current.filter((_, imageIndex) => imageIndex !== index),
                            )
                          }
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}

                <button
                  className="text-button"
                  onClick={addCurrentComplexDraft}
                  disabled={!statusOk || busy || (!complexText.trim() && !complexImages.length)}
                >
                  <Plus size={17} />
                  <span>作为一条素材加入待保存列表</span>
                </button>

                {complexDrafts.length ? (
                  <div className="complex-draft-list">
                    <strong>待保存 {complexDrafts.length} 条</strong>
                    {complexDrafts.map((draft, index) => (
                      <div className="complex-draft-row" key={draft.id}>
                        <span>{index + 1}</span>
                        <div>
                          <strong>{draft.title || complexDraftTitle(draft)}</strong>
                          <small>
                            {draft.text ? `${draft.text.split(/\r\n|\r|\n/).length} 行文本` : ''}
                            {draft.text && draft.images.length ? ' · ' : ''}
                            {draft.images.length ? `${draft.images.length} 张图片` : ''}
                          </small>
                        </div>
                        <button
                          className="icon-button compact danger"
                          title="移除待保存素材"
                          onClick={() =>
                            setComplexDrafts((current) =>
                              current.filter((entry) => entry.id !== draft.id),
                            )
                          }
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}

                <div className="toolbar split">
                  <label className="toggle">
                    <input
                      type="checkbox"
                      checked={autoDeduplicate}
                      onChange={(event) => {
                        setAutoDeduplicate(event.target.checked)
                        persistSettings({ autoDeduplicate: event.target.checked })
                      }}
                    />
                    <span>自动去重</span>
                  </label>
                  <button
                    className="text-button primary"
                    onClick={saveComplexMaterials}
                    disabled={!statusOk || busy || !complexDrafts.length}
                  >
                    <Save size={17} />
                    <span>保存 {complexDrafts.length} 条</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="list-tools">
            <label className="search-box">
              <Search size={17} />
              <input
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder="搜索素材"
              />
            </label>
            <button
              className="text-button"
              onClick={selectAllFilteredItems}
              disabled={!filteredItems.length}
            >
              <Check size={17} />
              <span>全选</span>
            </button>
            <button
              className="icon-button danger"
              title={selectedItemIds.size ? `删除已选 ${selectedItemIds.size} 条素材` : '清空当前素材库'}
              onClick={requestClearGroupItems}
              disabled={!statusOk || busy || currentItems.length === 0}
            >
              <Trash2 size={18} />
            </button>
          </div>

          {selectedItemIds.size ? (
            <div className="batch-tools">
              <strong>已选 {selectedItemIds.size} 条</strong>
              <div className="button-row">
                <button className="text-button" onClick={() => batchUpdateItems(true)} disabled={busy}>
                  <Check size={17} />
                  <span>启用</span>
                </button>
                <button className="text-button" onClick={() => batchUpdateItems(false)} disabled={busy}>
                  <X size={17} />
                  <span>停用</span>
                </button>
                <select
                  value={moveTargetGroupId ?? ''}
                  onChange={(event) => setMoveTargetGroupId(Number(event.target.value) || null)}
                >
                  <option value="">移动到</option>
                  {data?.groups
                    .filter((group) => group.id !== selectedGroupId)
                    .map((group) => (
                      <option value={group.id} key={group.id}>
                        {group.name}
                      </option>
                    ))}
                </select>
                <button
                  className="text-button"
                  onClick={moveSelectedItems}
                  disabled={moveTargetGroupId === null || busy}
                >
                  <Layers size={17} />
                  <span>移动</span>
                </button>
                <button
                  className="text-button danger-text"
                  onClick={requestBatchDeleteItems}
                  disabled={busy}
                >
                  <Trash2 size={17} />
                  <span>删除</span>
                </button>
                <button className="icon-button" title="取消选择" onClick={() => setSelectedItemIds(new Set())}>
                  <X size={17} />
                </button>
              </div>
            </div>
          ) : null}

          <div className="material-list">
            {filteredItems.length === 0 ? (
              <div className="empty-state">暂无素材</div>
            ) : (
              filteredItems.map((item) => (
                <div className={item.enabled ? 'material-row' : 'material-row muted'} key={item.id}>
                  <label className="select-box" title="选择素材">
                    <input
                      type="checkbox"
                      checked={selectedItemIds.has(item.id)}
                      onChange={() => toggleSelectItem(item.id)}
                    />
                  </label>
                  <label className="switch" title="是否参与随机">
                    <input
                      type="checkbox"
                      checked={item.enabled}
                      onChange={() => toggleItem(item)}
                    />
                    <span />
                  </label>

                  {editingItemId === item.id ? (
                    <input
                      className="inline-input material-edit"
                      value={editingValue}
                      onChange={(event) => setEditingValue(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') saveItem(item.id, item.enabled)
                        if (event.key === 'Escape') setEditingItemId(null)
                      }}
                      autoFocus
                    />
                  ) : (
                    <div className="material-display">
                      <span className="material-value">
                        {item.title || materialValuePreview(item.value)}
                      </span>
                      <small>
                        {materialTypeLabel(item)}
                        {item.assetCount ? ` · ${item.assetCount} 张图片` : ''} · 权重{' '}
                        {normalizedWeight(item.weight)}
                      </small>
                    </div>
                  )}

                  {editingItemId === item.id ? (
                    <input
                      className="inline-input weight-edit"
                      type="number"
                      min={0}
                      step={0.1}
                      value={editingWeight}
                      onChange={(event) => setEditingWeight(Number(event.target.value))}
                      title="权重"
                    />
                  ) : null}

                  <div className="row-actions">
                    {editingItemId === item.id ? (
                      <>
                        <button
                          className="icon-button compact"
                          title="保存"
                          onClick={() => saveItem(item.id, item.enabled)}
                        >
                          <Check size={15} />
                        </button>
                        <button
                          className="icon-button compact"
                          title="取消"
                          onClick={() => setEditingItemId(null)}
                        >
                          <X size={15} />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          className="icon-button compact"
                          title={isComplexMaterial(item) ? '编辑并预览复杂素材' : '编辑'}
                          onClick={() => {
                            if (isComplexMaterial(item)) {
                              openComplexMaterialEditor(item)
                              return
                            }
                            setEditingItemId(item.id)
                            setEditingValue(item.value)
                            setEditingWeight(normalizedWeight(item.weight))
                          }}
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          className="icon-button compact danger"
                          title="删除"
                          onClick={() => deleteItem(item)}
                        >
                          <Trash2 size={15} />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="panel side-panel">
          <div className="tabs">
            <button
              className={rightTab === 'generator' ? 'tab active' : 'tab'}
              onClick={() => setRightTab('generator')}
            >
              <Shuffle size={16} />
              <span>生成</span>
            </button>
            <button
              className={rightTab === 'mysql' ? 'tab active' : 'tab'}
              onClick={() => setRightTab('mysql')}
            >
              <Database size={16} />
              <span>MySQL</span>
            </button>
            <button
              className={rightTab === 'history' ? 'tab active' : 'tab'}
              onClick={() => setRightTab('history')}
            >
              <History size={16} />
              <span>历史</span>
            </button>
            <button
              className={rightTab === 'memory' ? 'tab active' : 'tab'}
              onClick={() => setRightTab('memory')}
            >
              <Brain size={16} />
              <span>记忆</span>
            </button>
          </div>

          {rightTab === 'generator' ? (
            <div className="tab-page generator-page">
              <div className="preset-panel">
                <label>
                  <span>规则预设</span>
                  <select
                    value={selectedPresetId ?? ''}
                    onChange={(event) => {
                      const presetId = Number(event.target.value)
                      const preset = data?.presets.find((item) => item.id === presetId)
                      if (preset) {
                        applyPreset(preset)
                      } else {
                        setSelectedPresetId(null)
                      }
                    }}
                  >
                    <option value="">选择预设</option>
                    {data?.presets.map((preset) => (
                      <option value={preset.id} key={preset.id}>
                        {preset.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>预设名称</span>
                  <input
                    value={presetName}
                    onChange={(event) => setPresetName(event.target.value)}
                    placeholder="例如：常用 100 条"
                  />
                </label>
                <div className="button-row stretch">
                  <button className="text-button" onClick={savePreset} disabled={!statusOk || busy}>
                    <Save size={17} />
                    <span>保存预设</span>
                  </button>
                  <button
                    className="text-button danger-text"
                    onClick={deletePreset}
                    disabled={!statusOk || busy || !selectedPreset}
                  >
                    <Trash2 size={17} />
                    <span>删除</span>
                  </button>
                </div>
              </div>

              <div className="form-grid">
                <label>
                  <span>生成数量</span>
                  <input
                    type="number"
                    min={1}
                    max={MAX_GENERATION_COUNT}
                    value={generationCount}
                    onChange={(event) => setGenerationCount(Number(event.target.value))}
                  />
                </label>
                <label>
                  <span>输出格式</span>
                  <select
                    value={outputFormat}
                    onChange={(event) => {
                      const value = event.target.value as ExtendedOutputFormat
                      setOutputFormat(value)
                      persistSettings({ defaultOutputFormat: value })
                    }}
                  >
                    {OUTPUT_FORMATS.map((format) => (
                      <option value={format.value} key={format.value}>
                        {format.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {outputFormat === 'template' ? (
                <label className="template-box">
                  <span>输出模板</span>
                  <input
                    value={outputTemplate}
                    onChange={(event) => setOutputTemplate(event.target.value)}
                    placeholder="{序号}. {内容}"
                  />
                </label>
              ) : null}

              <div className="mix-panel">
                <label className="toggle">
                  <input
                    type="checkbox"
                    checked={useMixedGroups}
                    onChange={(event) => setUseMixedGroups(event.target.checked)}
                  />
                  <span>多素材库混合</span>
                </label>

                {useMixedGroups ? (
                  <div className="mix-list">
                    {data?.groups.map((group) => (
                      <label className="mix-row" key={group.id}>
                        <span>{group.name}</span>
                        <input
                          type="number"
                          min={0}
                          step={0.1}
                          value={groupRatios[group.id] ?? 1}
                          onChange={(event) =>
                            setGroupRatios((current) => ({
                              ...current,
                              [group.id]: Number(event.target.value),
                            }))
                          }
                        />
                      </label>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="option-grid">
                <label className="toggle">
                  <input
                    type="checkbox"
                    checked={allowRepeat}
                    onChange={(event) => {
                      setAllowRepeat(event.target.checked)
                      persistSettings({ defaultAllowRepeat: event.target.checked })
                    }}
                  />
                  <span>允许重复</span>
                </label>
                <label className="toggle">
                  <input
                    type="checkbox"
                    checked={includeIndex}
                    onChange={(event) => {
                      setIncludeIndex(event.target.checked)
                      persistSettings({ includeIndex: event.target.checked })
                    }}
                  />
                  <span>带序号</span>
                </label>
              </div>

              <button
                className="generate-button"
                onClick={generate}
                disabled={
                  !statusOk ||
                  busy ||
                  (useMixedGroups ? activeMixedGroupIds.length === 0 : enabledItems.length === 0)
                }
              >
                <Play size={20} fill="currentColor" />
                <span>生成</span>
              </button>
              <p className="helper-text">
                {useMixedGroups
                  ? `混合素材库 ${activeMixedGroupIds.length} 个`
                  : `可用素材 ${enabledItems.length} 条，去重后 ${availableUniqueValueCount} 条`}
              </p>

              <div className="result-header">
                <div>
                  <span className="eyebrow">结果</span>
                  <strong>{resultCount} 条</strong>
                  {resultSource ? <span className="result-source">{resultSource.label}</span> : null}
                </div>
                <div className="button-row">
                  <button
                    className="icon-button"
                    title="全屏预览"
                    onClick={() => setIsResultFullscreen(true)}
                    disabled={!resultText}
                  >
                    <Maximize2 size={18} />
                  </button>
                  <button
                    className="icon-button"
                    title="复制"
                    onClick={() => copyResult()}
                    disabled={!resultText}
                  >
                    <Copy size={18} />
                  </button>
                  <button
                    className="icon-button"
                    title="导出"
                    onClick={() => exportResult()}
                    disabled={!resultText}
                  >
                    <Download size={18} />
                  </button>
                </div>
              </div>

              {hasMediaResult && resultMediaPayload ? (
                <div className="media-result-box">
                  <MediaResultGrid
                    payload={resultMediaPayload}
                    assets={resultMediaAssets}
                    visibleLimit={resultMediaVisibleLimit}
                  />
                  {visibleResultMediaCount < resultMediaTotal ? (
                    <button
                      className="load-more-button"
                      onClick={() =>
                        setResultMediaVisibleLimit((current) => current + MEDIA_RESULT_PAGE_SIZE)
                      }
                    >
                      继续加载 {Math.min(MEDIA_RESULT_PAGE_SIZE, resultMediaTotal - visibleResultMediaCount)} 条
                    </button>
                  ) : null}
                </div>
              ) : (
                <textarea
                  className="result-box"
                  ref={resultRef}
                  value={resultText}
                  onChange={(event) => updateResultText(event.target.value)}
                  placeholder="暂无结果。生成后会显示在这里；重新打开应用时会自动显示上次历史生成记录。"
                  spellCheck={false}
                />
              )}
            </div>
          ) : null}

          {rightTab === 'mysql' ? (
            <div className="tab-page mysql-page">
              <div className="form-grid mysql-grid">
                <label>
                  <span>主机</span>
                  <input
                    value={dbConfig.host}
                    onChange={(event) =>
                      setDbConfig((current) => ({ ...current, host: event.target.value }))
                    }
                  />
                </label>
                <label>
                  <span>端口</span>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={dbConfig.port}
                    onChange={(event) =>
                      setDbConfig((current) => ({
                        ...current,
                        port: Number(event.target.value),
                      }))
                    }
                  />
                </label>
                <label>
                  <span>用户</span>
                  <input
                    value={dbConfig.user}
                    onChange={(event) =>
                      setDbConfig((current) => ({ ...current, user: event.target.value }))
                    }
                  />
                </label>
                <label>
                  <span>密码</span>
                  <input
                    type="password"
                    value={dbConfig.password}
                    onChange={(event) =>
                      setDbConfig((current) => ({ ...current, password: event.target.value }))
                    }
                  />
                </label>
                <label className="wide">
                  <span>数据库</span>
                  <input
                    value={dbConfig.database}
                    onChange={(event) =>
                      setDbConfig((current) => ({ ...current, database: event.target.value }))
                    }
                  />
                </label>
              </div>

              <div className="button-row stretch">
                <button className="text-button" onClick={testDb} disabled={busy}>
                  <RefreshCw size={17} />
                  <span>测试</span>
                </button>
                <button className="text-button primary" onClick={initializeDb} disabled={busy}>
                  <Database size={17} />
                  <span>保存并初始化</span>
                </button>
              </div>

              <div className="schema-box">
                <FileText size={18} />
                <span>
                  material_groups / material_items / material_assets / generation_history /
                  generation_history_assets / generation_presets / memory_plans / memory_reviews /
                  quote_groups / quote_items / app_settings
                </span>
              </div>

              <div className="schema-box warning">
                <Settings size={18} />
                <span>密码会保存在本机配置文件中，界面和手机接口不会回显已保存密码。</span>
              </div>

              {browserMode ? (
                <div className="schema-box">
                  <Database size={18} />
                  <span>
                    当前为手机浏览器模式。手机和电脑连接同一 Wi-Fi 后，使用当前地址访问：
                    {browserAddress}
                  </span>
                </div>
              ) : null}

              <div className="backup-panel">
                <div>
                  <strong>备份 / 恢复</strong>
                  <span>导出或恢复全部素材库、图片素材、历史、规则和设置。</span>
                </div>
                <div className="button-row stretch">
                  <button className="text-button" onClick={exportBackup} disabled={!statusOk || busy}>
                    <Download size={17} />
                    <span>导出备份</span>
                  </button>
                  <button className="text-button" onClick={importBackup} disabled={!statusOk || busy}>
                    <Upload size={17} />
                    <span>导入恢复</span>
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {rightTab === 'history' ? (
            <div className="tab-page history-page">
              <div className="history-tools">
                <strong>{data?.history.length ?? 0} 条历史</strong>
                <button
                  className="icon-button danger"
                  title="清空历史"
                  onClick={clearHistory}
                  disabled={!data?.history.length}
                >
                  <Trash2 size={18} />
                </button>
              </div>
              <div className="history-list">
                {data?.history.length ? (
                  data.history.map((entry) => (
                    <article className="history-row" key={entry.id}>
                      <div>
                        <strong>{entry.sourceLabel ?? entry.groupName ?? '未知来源'}</strong>
                        <span>
                          {entry.createdAt} · {entry.countRequested} 条 ·{' '}
                          {entry.allowRepeat ? '可重复' : '不重复'}
                          {entry.hasMedia ? ' · 图文' : ''} · 预览{' '}
                          {Math.min(entry.resultLength, entry.resultPreview.length)} /{' '}
                          {entry.resultLength} 字符
                        </span>
                      </div>
                      <pre>{entry.resultPreview}</pre>
                      <div className="button-row">
                        <button
                          className="icon-button"
                          title="查看完整结果"
                          onClick={() => openHistory(entry)}
                        >
                          <Maximize2 size={17} />
                        </button>
                        <button
                          className="icon-button"
                          title="复制"
                          onClick={() => copyHistory(entry)}
                        >
                          <Copy size={17} />
                        </button>
                        <button
                          className="icon-button"
                          title="导出"
                          onClick={() => exportHistory(entry)}
                        >
                          <Download size={17} />
                        </button>
                        <button
                          className="icon-button danger"
                          title="删除"
                          onClick={() => deleteHistory(entry.id)}
                        >
                          <Trash2 size={17} />
                        </button>
                      </div>
                    </article>
                  ))
                ) : (
                  <div className="empty-state">暂无历史</div>
                )}
              </div>
            </div>
          ) : null}

          {rightTab === 'memory' ? (
            <div className="tab-page memory-page">
              <section className="memory-settings">
                <div>
                  <span className="eyebrow">个人记忆</span>
                  <strong>主动回忆，自适应间隔，19 点汇总</strong>
                </div>
                <div className="memory-setting-grid">
                  <label className="toggle">
                    <input
                      type="checkbox"
                      checked={data?.settings.memoryEnabled ?? true}
                      onChange={(event) => persistSettings({ memoryEnabled: event.target.checked })}
                    />
                    <span>启用记忆</span>
                  </label>
                  <label className="toggle">
                    <input
                      type="checkbox"
                      checked={data?.settings.memoryAutoAddHistory ?? true}
                      onChange={(event) =>
                        persistSettings({ memoryAutoAddHistory: event.target.checked })
                      }
                    />
                    <span>生成后自动加入</span>
                  </label>
                  <label>
                    <span>汇总时间</span>
                    <input
                      type="time"
                      value={data?.settings.memoryNotifyTime ?? '19:00'}
                      onChange={(event) => persistSettings({ memoryNotifyTime: event.target.value })}
                    />
                  </label>
                  <label>
                    <span>每日展示上限</span>
                    <input
                      type="number"
                      min={10}
                      max={500}
                      value={data?.settings.memoryMaxDailyReviews ?? 50}
                      onChange={(event) =>
                        persistSettings({ memoryMaxDailyReviews: Number(event.target.value) })
                      }
                    />
                  </label>
                  <label>
                    <span>目标记忆率</span>
                    <select
                      value={data?.settings.memoryDesiredRetention ?? 0.9}
                      onChange={(event) =>
                        persistSettings({ memoryDesiredRetention: Number(event.target.value) })
                      }
                    >
                      <option value={0.85}>轻松 85%</option>
                      <option value={0.9}>均衡 90%</option>
                      <option value={0.93}>强化 93%</option>
                      <option value={0.95}>高强度 95%</option>
                    </select>
                  </label>
                </div>
                <div className="button-row">
                  <button className="text-button" onClick={backfillMemory} disabled={!statusOk || busy}>
                    <Clock3 size={17} />
                    <span>旧历史加入记忆</span>
                  </button>
                  <button className="text-button" onClick={undoLastMemoryReview} disabled={!statusOk || busy}>
                    <Undo2 size={17} />
                    <span>撤销最近反馈</span>
                  </button>
                </div>
              </section>

              <section className="memory-summary-grid">
                <div className="memory-stat">
                  <span>待复习</span>
                  <strong>{memorySummary?.dueCount ?? 0}</strong>
                </div>
                <div className="memory-stat">
                  <span>逾期</span>
                  <strong>{memorySummary?.overdueCount ?? 0}</strong>
                </div>
                <div className="memory-stat">
                  <span>计划</span>
                  <strong>{memorySummary?.totalPlans ?? 0}</strong>
                </div>
                <div className="memory-stat">
                  <span>实际记得</span>
                  <strong>{memorySummary?.recallRate ?? 0}%</strong>
                </div>
                <div className="memory-stat">
                  <span>难记项</span>
                  <strong>{memorySummary?.leechCount ?? 0}</strong>
                </div>
                <div className="memory-stat">
                  <span>已反馈</span>
                  <strong>{memorySummary?.reviewedCount ?? 0}</strong>
                </div>
              </section>

              <section className="memory-curve-card">
                <div className="memory-section-head">
                  <div>
                    <span className="eyebrow">自适应记忆曲线</span>
                    <strong>反馈越准确，下一次间隔越适合个人</strong>
                  </div>
                  <Bell size={18} />
                </div>
                <svg className="memory-curve" viewBox="0 0 320 120" role="img">
                  <path d="M18 22 C 62 46, 72 86, 96 94 C 126 74, 135 54, 154 34 C 184 58, 196 88, 220 96 C 252 76, 272 50, 302 26" />
                  {[18, 96, 154, 220, 302].map((x, index) => (
                    <circle cx={x} cy={[22, 94, 34, 96, 26][index]} r="4" key={x} />
                  ))}
                </svg>
                <div className="memory-intervals">
                  {['新学习', '10分钟', '困难 30分', '记得 1天', '熟练 3天', '动态增长'].map(
                    (label) => (
                      <span key={label}>{label}</span>
                    ),
                  )}
                </div>
              </section>

              <section className="memory-section">
                <div className="memory-section-head">
                  <div>
                    <span className="eyebrow">今日与逾期</span>
                    <strong>{data?.memory.dueReviews.length ?? 0} 条待处理</strong>
                  </div>
                  <button className="icon-button" title="刷新" onClick={refreshData} disabled={busy}>
                    <RefreshCw size={17} />
                  </button>
                </div>

                <div className="memory-review-list">
                  {memoryActionNotice ? (
                    <div className="memory-action-notice" role="status">
                      <Clock3 size={16} />
                      <span>{memoryActionNotice}</span>
                      <button
                        className="icon-button quiet"
                        title="关闭提示"
                        aria-label="关闭提示"
                        onClick={() => setMemoryActionNotice('')}
                      >
                        <X size={15} />
                      </button>
                    </div>
                  ) : null}
                  {data?.memory.dueReviews.length ? (
                    data.memory.dueReviews.map((review) => (
                      <article className="memory-review-row" key={review.id}>
                        <div className="memory-review-main">
                          <strong>{memorySourceName(review)}</strong>
                          <span>
                            第 {review.reviewCount + 1} 次 · {review.intervalLabel} · 到期{' '}
                            {review.effectiveDueAt}
                          </span>
                          <div className="memory-review-metrics">
                            <span>记忆概率 {Math.round(review.retrievability)}%</span>
                            <span>难度 {review.difficulty.toFixed(1)}</span>
                            <span>稳定性 {review.stabilityDays.toFixed(1)} 天</span>
                            {review.lapseCount >= 5 ? <strong>难记项</strong> : null}
                          </div>
                          <p className="memory-hidden-answer">内容已隐藏，请先尝试主动回忆。</p>
                        </div>
                        <div className="button-row">
                          <button
                            className="text-button primary"
                            title="开始主动回忆"
                            aria-label="开始主动回忆"
                            onClick={() => beginMemoryReview(review)}
                            disabled={busy}
                          >
                            <Play size={17} />
                            <span>开始复习</span>
                          </button>
                          <button
                            className="icon-button"
                            title="查看完整复习时间轴"
                            aria-label="查看完整复习时间轴"
                            onClick={() => loadMemoryTimeline(review)}
                            disabled={busy}
                          >
                            <CalendarDays size={17} />
                          </button>
                          <button
                            className="text-button memory-postpone-button"
                            title={`推迟到明天 ${data?.settings.memoryNotifyTime ?? '19:00'} 复习`}
                            aria-label={`推迟到明天 ${data?.settings.memoryNotifyTime ?? '19:00'} 复习`}
                            onClick={() => updateMemoryReview(review, 'postponed')}
                            disabled={busy}
                          >
                            <Clock3 size={17} />
                            <span>明日 {data?.settings.memoryNotifyTime ?? '19:00'}</span>
                          </button>
                        </div>
                      </article>
                    ))
                  ) : (
                    <div className="empty-state">暂无到期复习</div>
                  )}
                </div>
              </section>

              <section className="memory-section">
                <div className="memory-section-head">
                  <div>
                    <span className="eyebrow">未来 30 天</span>
                    <strong>复习数量</strong>
                  </div>
                  <BarChart3 size={18} />
                </div>
                <div className="memory-bars">
                  {data?.memory.dayCounts.length ? (
                    data.memory.dayCounts.map((day) => (
                      <div className="memory-bar-row" key={day.date}>
                        <span>{day.date.slice(5)}</span>
                        <div>
                          <i style={{ width: `${Math.max(6, (day.count / maxMemoryDayCount) * 100)}%` }} />
                        </div>
                        <strong>{day.count}</strong>
                      </div>
                    ))
                  ) : (
                    <div className="empty-state">暂无未来复习任务</div>
                  )}
                </div>
              </section>

              <section className="memory-section">
                <div className="memory-section-head">
                  <div>
                    <span className="eyebrow">即将到期</span>
                    <strong>{data?.memory.upcomingReviews.length ?? 0} 条</strong>
                  </div>
                  <Clock3 size={18} />
                </div>
                <div className="memory-upcoming-list">
                  {data?.memory.upcomingReviews.length ? (
                    data.memory.upcomingReviews.map((review) => (
                      <button
                        className="memory-upcoming-row"
                        key={review.id}
                        onClick={() => loadMemoryTimeline(review)}
                      >
                        <span>{review.effectiveDueAt}</span>
                        <strong>{memorySourceName(review)}</strong>
                        <em>预计记忆 {Math.round(review.retrievability)}%</em>
                      </button>
                    ))
                  ) : (
                    <div className="empty-state">暂无即将到期任务</div>
                  )}
                </div>
              </section>

            </div>
          ) : null}
        </section>
      </section>

      {isResultFullscreen ? (
        <section className="result-fullscreen" role="dialog" aria-modal="true">
          <div className="result-fullscreen-panel">
            <header className="result-fullscreen-header">
              <div>
                <span className="eyebrow">结果预览</span>
                <strong>{resultCount} 条</strong>
              </div>
              <div className="button-row">
                <button
                  className="text-button"
                  onClick={() => copyResult()}
                  disabled={!resultText}
                >
                  <Copy size={17} />
                  <span>复制</span>
                </button>
                <button
                  className="text-button"
                  onClick={() => exportResult()}
                  disabled={!resultText}
                >
                  <Download size={17} />
                  <span>导出</span>
                </button>
                <button
                  className="icon-button"
                  title="关闭"
                  onClick={() => setIsResultFullscreen(false)}
                >
                  <X size={20} />
                </button>
              </div>
            </header>

            {hasMediaResult && resultMediaPayload ? (
              <div className="result-fullscreen-media">
                <MediaResultGrid
                  payload={resultMediaPayload}
                  assets={resultMediaAssets}
                  visibleLimit={resultMediaVisibleLimit}
                  fullscreen
                />
                {visibleResultMediaCount < resultMediaTotal ? (
                  <button
                    className="load-more-button"
                    onClick={() =>
                      setResultMediaVisibleLimit((current) => current + MEDIA_RESULT_PAGE_SIZE)
                    }
                  >
                    继续加载 {Math.min(MEDIA_RESULT_PAGE_SIZE, resultMediaTotal - visibleResultMediaCount)} 条
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="result-fullscreen-grid">
                {fullscreenItems.map((item, index) => (
                  <div className="result-fullscreen-item" key={index}>
                    <span>{index + 1}</span>
                    <strong>{item}</strong>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      ) : null}

      {complexEditorItem ? (
        <section className="material-editor-overlay" role="dialog" aria-modal="true" aria-label="编辑复杂素材">
          <div className="material-editor-dialog">
            <header className="material-editor-header">
              <div>
                <span className="eyebrow">{materialTypeLabel(complexEditorItem)}</span>
                <strong>编辑复杂素材</strong>
              </div>
              <button className="icon-button" title="关闭" onClick={closeComplexMaterialEditor}>
                <X size={20} />
              </button>
            </header>

            <div className="material-editor-body">
              <div className="material-editor-fields">
                <label>
                  <span>素材标题</span>
                  <input
                    value={complexEditorTitle}
                    onChange={(event) => setComplexEditorTitle(event.target.value)}
                    placeholder="素材标题，可不填"
                    maxLength={200}
                    disabled={complexEditorLoading}
                  />
                </label>
                <label className="material-editor-text-field">
                  <span>文本内容</span>
                  <textarea
                    value={complexEditorText}
                    onChange={(event) => setComplexEditorText(event.target.value)}
                    placeholder="整段文本会继续作为一条素材"
                    disabled={complexEditorLoading}
                  />
                </label>
                <div className="material-editor-options">
                  <label className="check-option">
                    <input
                      type="checkbox"
                      checked={complexEditorEnabled}
                      onChange={(event) => setComplexEditorEnabled(event.target.checked)}
                    />
                    <span>参与随机</span>
                  </label>
                  <label>
                    <span>权重</span>
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      value={complexEditorWeight}
                      onChange={(event) => setComplexEditorWeight(Number(event.target.value))}
                    />
                  </label>
                </div>
              </div>

              <div className="material-editor-gallery">
                <div className="material-editor-gallery-head">
                  <div>
                    <span className="eyebrow">图片内容</span>
                    <strong>{complexEditorAssets.length + complexEditorNewImages.length} 张</strong>
                  </div>
                  <button
                    className="text-button"
                    onClick={() => complexEditorImageInputRef.current?.click()}
                    disabled={complexEditorLoading || complexEditorAssets.length + complexEditorNewImages.length >= 30}
                  >
                    <ImagePlus size={17} />
                    <span>添加图片</span>
                  </button>
                </div>

                {complexEditorLoading ? (
                  <div className="empty-state">正在读取素材详情...</div>
                ) : complexEditorAssets.length || complexEditorNewImages.length ? (
                  <div className="material-image-grid">
                    {complexEditorAssets.map((asset) => (
                      <figure className="material-image-tile" key={asset.id}>
                        {asset.dataUrl ? (
                          <img src={asset.dataUrl} alt={asset.fileName} />
                        ) : (
                          <div className="material-image-missing">图片文件缺失</div>
                        )}
                        <figcaption>
                          <span title={asset.fileName}>{asset.fileName}</span>
                          <small>{formatFileSize(asset.fileSize)}</small>
                        </figcaption>
                        <button
                          className="icon-button compact danger"
                          title="移除图片"
                          onClick={() =>
                            setComplexEditorAssets((current) =>
                              current.filter((entry) => entry.id !== asset.id),
                            )
                          }
                        >
                          <Trash2 size={15} />
                        </button>
                      </figure>
                    ))}
                    {complexEditorNewImages.map((file, index) => (
                      <figure
                        className="material-image-tile material-image-new"
                        key={`${file.name}:${file.size}:${file.lastModified}`}
                      >
                        <LocalImagePreview file={file} />
                        <figcaption>
                          <span title={file.name}>{file.name}</span>
                          <small>新图片 · {formatFileSize(file.size)}</small>
                        </figcaption>
                        <button
                          className="icon-button compact danger"
                          title="移除图片"
                          onClick={() =>
                            setComplexEditorNewImages((current) =>
                              current.filter((_, currentIndex) => currentIndex !== index),
                            )
                          }
                        >
                          <Trash2 size={15} />
                        </button>
                      </figure>
                    ))}
                  </div>
                ) : (
                  <div className="empty-state material-image-empty">当前没有图片</div>
                )}

                <div
                  className={isDraggingEditorImages ? 'image-drop-zone dragging' : 'image-drop-zone'}
                  onDragEnter={(event) => {
                    event.preventDefault()
                    setIsDraggingEditorImages(true)
                  }}
                  onDragOver={(event) => event.preventDefault()}
                  onDragLeave={(event) => {
                    event.preventDefault()
                    if (event.currentTarget === event.target) setIsDraggingEditorImages(false)
                  }}
                  onDrop={(event) => {
                    event.preventDefault()
                    setIsDraggingEditorImages(false)
                    addComplexEditorImages(Array.from(event.dataTransfer.files))
                  }}
                >
                  <Upload size={22} />
                  <span>拖拽图片到这里，或从电脑、手机相册选择</span>
                  <button className="text-button" onClick={() => complexEditorImageInputRef.current?.click()}>
                    选择图片
                  </button>
                </div>
                <input
                  ref={complexEditorImageInputRef}
                  className="visually-hidden"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  multiple
                  onChange={(event) => {
                    addComplexEditorImages(Array.from(event.target.files ?? []))
                    event.currentTarget.value = ''
                  }}
                />
              </div>
            </div>

            <footer className="material-editor-footer">
              <span>删除图片、追加图片等修改仅在保存后生效</span>
              <div className="button-row">
                <button className="text-button" onClick={closeComplexMaterialEditor}>
                  取消
                </button>
                <button
                  className="text-button primary"
                  onClick={saveComplexMaterialEditor}
                  disabled={busy || complexEditorLoading}
                >
                  <Save size={17} />
                  <span>保存修改</span>
                </button>
              </div>
            </footer>
          </div>
        </section>
      ) : null}

      {quoteManagerOpen ? (
        <section className="quote-manager-overlay" role="dialog" aria-modal="true">
          <div className="quote-manager">
            <header className="quote-manager-header">
              <div>
                <span className="eyebrow">语录库</span>
                <strong>随机语录管理</strong>
              </div>
              <button
                className="icon-button"
                title="关闭"
                onClick={() => setQuoteManagerOpen(false)}
              >
                <X size={20} />
              </button>
            </header>

            <div className="quote-manager-body">
              <aside className="quote-group-panel">
                <div className="group-create">
                  <input
                    value={newQuoteGroupName}
                    onChange={(event) => setNewQuoteGroupName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') createQuoteGroup()
                    }}
                    placeholder="新语录库"
                  />
                  <button
                    className="icon-button primary"
                    title="新增语录库"
                    onClick={createQuoteGroup}
                    disabled={busy || !newQuoteGroupName.trim()}
                  >
                    <Plus size={18} />
                  </button>
                </div>

                <div className="quote-group-list">
                  {data?.quoteGroups.map((group) => (
                    <div
                      className={group.id === selectedQuoteGroupId ? 'quote-group-row active' : 'quote-group-row'}
                      key={group.id}
                      onClick={() => {
                        setSelectedQuoteGroupId(group.id)
                        setCurrentQuoteId(null)
                      }}
                    >
                      <div className="quote-group-main">
                        {renamingQuoteGroupId === group.id ? (
                          <input
                            value={renameQuoteGroupValue}
                            onChange={(event) => setRenameQuoteGroupValue(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') renameQuoteGroup()
                            }}
                            autoFocus
                          />
                        ) : (
                          <>
                            <strong>{group.name}</strong>
                            <span>{group.itemCount} 条</span>
                          </>
                        )}
                      </div>
                      <div className="row-actions">
                        {renamingQuoteGroupId === group.id ? (
                          <>
                            <button
                              className="icon-button compact primary"
                              title="保存"
                              onClick={(event) => {
                                event.stopPropagation()
                                renameQuoteGroup()
                              }}
                            >
                              <Check size={15} />
                            </button>
                            <button
                              className="icon-button compact"
                              title="取消"
                              onClick={(event) => {
                                event.stopPropagation()
                                setRenamingQuoteGroupId(null)
                              }}
                            >
                              <X size={15} />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              className="icon-button compact"
                              title="重命名"
                              onClick={(event) => {
                                event.stopPropagation()
                                setRenamingQuoteGroupId(group.id)
                                setRenameQuoteGroupValue(group.name)
                              }}
                            >
                              <Pencil size={15} />
                            </button>
                            <button
                              className="icon-button compact danger"
                              title="删除语录库"
                              onClick={(event) => {
                                event.stopPropagation()
                                deleteQuoteGroup(group)
                              }}
                              disabled={busy || (data?.quoteGroups.length ?? 0) <= 1}
                            >
                              <Trash2 size={15} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </aside>

              <section className="quote-editor-panel">
                <div className="quote-editor-head">
                  <div>
                    <span className="eyebrow">当前语录库</span>
                    <strong>{selectedQuoteGroup?.name ?? '未选择'}</strong>
                  </div>
                  <div className="stat-strip">
                    <span>{quoteItemsForGroup.length} 条</span>
                    <span>{enabledQuoteItems.length} 可用</span>
                  </div>
                </div>

                <textarea
                  className="quote-input"
                  value={quoteInput}
                  onChange={(event) => setQuoteInput(event.target.value)}
                  placeholder="批量输入语录，一行一句"
                  spellCheck={false}
                />

                <div className="toolbar split">
                  <span className="helper-text">保存时自动跳过当前语录库内重复内容</span>
                  <div className="button-row">
                    <button
                      className="text-button"
                      onClick={exportQuoteGroup}
                      disabled={busy || !quoteItemsForGroup.length}
                    >
                      <Download size={17} />
                      <span>导出</span>
                    </button>
                    <button
                      className="text-button primary"
                      onClick={addQuotes}
                      disabled={busy || !selectedQuoteGroup || !quoteInput.trim()}
                    >
                      <Save size={17} />
                      <span>保存语录</span>
                    </button>
                  </div>
                </div>

                <div className="list-tools quote-list-tools">
                  <label className="search-box">
                    <Search size={17} />
                    <input
                      value={quoteSearchTerm}
                      onChange={(event) => setQuoteSearchTerm(event.target.value)}
                      placeholder="搜索语录"
                    />
                  </label>
                  <button
                    className="text-button"
                    onClick={() => refreshQuote(true)}
                    disabled={!enabledQuoteItems.length}
                  >
                    <Shuffle size={17} />
                    <span>随机</span>
                  </button>
                </div>

                <div className="quote-item-list">
                  {filteredQuoteItems.length ? (
                    filteredQuoteItems.map((quote) => (
                      <article className="quote-item-row" key={quote.id}>
                        <label className="switch">
                          <input
                            type="checkbox"
                            checked={quote.enabled}
                            onChange={(event) =>
                              updateQuoteItem(quote, { enabled: event.target.checked })
                            }
                            disabled={busy}
                          />
                          <span />
                        </label>

                        <div className="quote-item-content">
                          {editingQuoteId === quote.id ? (
                            <div className="quote-edit-form">
                              <textarea
                                value={editingQuoteValue}
                                onChange={(event) => setEditingQuoteValue(event.target.value)}
                                spellCheck={false}
                                autoFocus
                              />
                              <label>
                                <span>权重</span>
                                <input
                                  type="number"
                                  min={0}
                                  step={0.1}
                                  value={editingQuoteWeight}
                                  onChange={(event) =>
                                    setEditingQuoteWeight(Number(event.target.value))
                                  }
                                />
                              </label>
                            </div>
                          ) : (
                            <>
                              <strong>{quote.value}</strong>
                              <span>
                                权重 {quote.weight}
                                {quote.pinned ? ' · 已固定' : ''}
                              </span>
                            </>
                          )}
                        </div>

                        <div className="row-actions">
                          {editingQuoteId === quote.id ? (
                            <>
                              <button
                                className="icon-button compact primary"
                                title="保存"
                                onClick={() => saveEditingQuote(quote)}
                                disabled={busy || !editingQuoteValue.trim()}
                              >
                                <Check size={15} />
                              </button>
                              <button
                                className="icon-button compact"
                                title="取消"
                                onClick={() => setEditingQuoteId(null)}
                                disabled={busy}
                              >
                                <X size={15} />
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                className={quote.pinned ? 'icon-button compact primary' : 'icon-button compact'}
                                title={quote.pinned ? '取消固定' : '固定显示'}
                                onClick={() => updateQuoteItem(quote, { pinned: !quote.pinned })}
                                disabled={busy}
                              >
                                <Pin size={15} />
                              </button>
                              <button
                                className="icon-button compact"
                                title="编辑"
                                onClick={() => startEditQuote(quote)}
                                disabled={busy}
                              >
                                <Pencil size={15} />
                              </button>
                              <button
                                className="icon-button compact danger"
                                title="删除"
                                onClick={() => deleteQuoteItem(quote)}
                                disabled={busy}
                              >
                                <Trash2 size={15} />
                              </button>
                            </>
                          )}
                        </div>
                      </article>
                    ))
                  ) : (
                    <div className="empty-state">暂无语录</div>
                  )}
                </div>
              </section>
            </div>
          </div>
        </section>
      ) : null}

      {pendingDeleteGroup ? (
        <section className="confirm-overlay" role="dialog" aria-modal="true">
          <div className="confirm-dialog">
            <div>
              <span className="eyebrow">删除素材库</span>
              <strong>{pendingDeleteGroup.name}</strong>
              <p>
                删除后，该素材库下的素材会一起删除；已有历史记录会保留，但不再关联这个素材库。
              </p>
            </div>
            <div className="button-row stretch">
              <button
                className="text-button"
                onClick={() => setPendingDeleteGroup(null)}
                disabled={busy}
              >
                <X size={17} />
                <span>取消</span>
              </button>
              <button
                className="text-button danger-text"
                onClick={confirmDeleteGroup}
                disabled={busy}
              >
                <Trash2 size={17} />
                <span>确认删除</span>
              </button>
            </div>
          </div>
        </section>
      ) : null}

      {pendingBatchDeleteIds.length ? (
        <section className="confirm-overlay" role="dialog" aria-modal="true">
          <div className="confirm-dialog">
            <div>
              <span className="eyebrow">批量删除素材</span>
              <strong>已选 {pendingBatchDeleteIds.length} 条素材</strong>
              <p>确认删除这些素材？删除后不会影响已有历史记录，但素材列表中将不再显示。</p>
            </div>
            <div className="button-row stretch">
              <button
                className="text-button"
                onClick={() => setPendingBatchDeleteIds([])}
                disabled={busy}
              >
                <X size={17} />
                <span>取消</span>
              </button>
              <button
                className="text-button danger-text"
                onClick={confirmBatchDeleteItems}
                disabled={busy}
              >
                <Trash2 size={17} />
                <span>确认删除</span>
              </button>
            </div>
          </div>
        </section>
      ) : null}

      {pendingClearGroup ? (
        <section className="confirm-overlay" role="dialog" aria-modal="true">
          <div className="confirm-dialog">
            <div>
              <span className="eyebrow">清空素材库</span>
              <strong>{pendingClearGroup.name}</strong>
              <p>确认清空当前素材库下的全部素材？已有历史记录会保留。</p>
            </div>
            <div className="button-row stretch">
              <button
                className="text-button"
                onClick={() => setPendingClearGroup(null)}
                disabled={busy}
              >
                <X size={17} />
                <span>取消</span>
              </button>
              <button
                className="text-button danger-text"
                onClick={confirmClearGroupItems}
                disabled={busy}
              >
                <Trash2 size={17} />
                <span>确认清空</span>
              </button>
            </div>
          </div>
        </section>
      ) : null}

      {activeMemoryReview ? (
        <section
          className="memory-study-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="主动回忆"
        >
          <div className="memory-study-panel">
            <header className="memory-study-header">
              <div>
                <span className="eyebrow">主动回忆</span>
                <strong>{memorySourceName(activeMemoryReview)}</strong>
                <p>
                  记忆概率 {Math.round(activeMemoryReview.retrievability)}% · 难度{' '}
                  {activeMemoryReview.difficulty.toFixed(1)} · 已复习{' '}
                  {activeMemoryReview.reviewCount} 次
                </p>
              </div>
              <button
                className="icon-button"
                title="关闭复习"
                aria-label="关闭复习"
                onClick={closeMemoryReview}
                disabled={busy}
              >
                <X size={20} />
              </button>
            </header>

            {!memoryAnswerVisible ? (
              <div className="memory-recall-prompt">
                <Brain size={40} />
                <strong>先不要看内容</strong>
                <p>请回忆这次历史中包含的知识点。完成回忆后再显示答案。</p>
                <button
                  className="text-button primary"
                  onClick={() => {
                    setMemoryAnswerVisible(true)
                    setMemoryStudyError('')
                    setMemoryReviewVisibleLimit(MEMORY_REVIEW_PAGE_SIZE)
                  }}
                >
                  <BookOpen size={18} />
                  <span>显示内容</span>
                </button>
              </div>
            ) : (
              <>
                <div className="memory-answer-grid">
                  {visibleMemoryReviewItems.map((item, index) => (
                    <div className="result-fullscreen-item" key={index}>
                      <span>{index + 1}</span>
                      <strong>{item}</strong>
                    </div>
                  ))}
                  {hiddenMemoryReviewCount ? (
                    <button
                      className="memory-show-more"
                      onClick={() =>
                        setMemoryReviewVisibleLimit((limit) => limit + MEMORY_REVIEW_PAGE_SIZE)
                      }
                    >
                      继续显示 {Math.min(MEMORY_REVIEW_PAGE_SIZE, hiddenMemoryReviewCount)} 条，
                      剩余 {hiddenMemoryReviewCount} 条
                    </button>
                  ) : null}
                </div>
                <footer className="memory-rating-bar">
                  <div>
                    <span>根据刚才的真实回忆情况选择</span>
                    <strong>反馈将决定下一次复习时间</strong>
                    {memoryReviewItems.length > visibleMemoryReviewItems.length ? (
                      <small>已先显示 {visibleMemoryReviewItems.length} / {memoryReviewItems.length} 条</small>
                    ) : null}
                    {memoryStudyError ? <em>{memoryStudyError}</em> : null}
                  </div>
                  <div className="memory-rating-buttons">
                    <button className="memory-rating again" onClick={() => rateMemoryReview('again')} disabled={busy}>
                      <X size={17} />
                      <span>忘记</span>
                      <em>10 分钟</em>
                    </button>
                    <button className="memory-rating hard" onClick={() => rateMemoryReview('hard')} disabled={busy}>
                      <Clock3 size={17} />
                      <span>困难</span>
                      <em>较快再练</em>
                    </button>
                    <button className="memory-rating good" onClick={() => rateMemoryReview('good')} disabled={busy}>
                      <Check size={17} />
                      <span>记得</span>
                      <em>正常间隔</em>
                    </button>
                    <button className="memory-rating easy" onClick={() => rateMemoryReview('easy')} disabled={busy}>
                      <Brain size={17} />
                      <span>熟练</span>
                      <em>延长间隔</em>
                    </button>
                  </div>
                </footer>
              </>
            )}
          </div>
        </section>
      ) : null}

      {memoryTimeline.length ? (
        <section className="confirm-overlay" role="dialog" aria-modal="true" aria-label="完整复习时间轴">
          <div className="confirm-dialog memory-timeline-dialog">
            <div className="memory-section-head">
              <div>
                <span className="eyebrow">完整时间轴</span>
                <strong>{memoryTimelineTitle}</strong>
              </div>
              <button
                className="icon-button"
                title="关闭时间轴"
                aria-label="关闭时间轴"
                onClick={() => {
                  setMemoryTimeline([])
                  setMemoryTimelineTitle('')
                }}
              >
                <X size={17} />
              </button>
            </div>
            <div className="memory-timeline">
              {memoryTimeline.map((review) => (
                <div className={`memory-timeline-node ${review.status}`} key={review.id}>
                  <span>{review.stage}</span>
                  <div>
                    <strong>
                      {review.rating ? `${memoryRatingLabel(review.rating)} · ` : ''}
                      {review.intervalLabel}
                    </strong>
                    <em>{review.effectiveDueAt}</em>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : null}
    </main>
  )
}

function MediaResultGrid({
  payload,
  assets,
  visibleLimit,
  fullscreen = false,
}: {
  payload: MediaHistoryPayload
  assets: MaterialAsset[]
  visibleLimit: number
  fullscreen?: boolean
}) {
  const assetMap = new Map(assets.map((asset) => [asset.id, asset]))
  const entries = payload.sequence.slice(0, visibleLimit)

  return (
    <div className={`media-result-grid ${fullscreen ? 'fullscreen' : ''}`}>
      {entries.map((itemId, index) => {
        const item = payload.items[String(itemId)]
        if (!item) {
          return (
            <article className="media-result-card missing" key={`${index}-${itemId}`}>
              <span className="media-result-index">{index + 1}</span>
              <strong>素材已缺失</strong>
            </article>
          )
        }
        const itemAssets = item.assetIds
          .map((assetId) => assetMap.get(assetId))
          .filter((asset): asset is MaterialAsset => Boolean(asset))
        const title = item.title || materialValuePreview(item.text || itemAssets[0]?.fileName || '')

        return (
          <article className="media-result-card" key={`${index}-${itemId}-${item.assetIds.join('-')}`}>
            <span className="media-result-index">{index + 1}</span>
            <div className="media-result-content">
              {title ? <strong>{title}</strong> : null}
              {item.text ? <pre>{item.text}</pre> : null}
              {itemAssets.length ? (
                <div className={`media-result-images count-${Math.min(itemAssets.length, 4)}`}>
                  {itemAssets.map((asset) =>
                    asset.dataUrl ? (
                      <img key={asset.id} src={asset.dataUrl} alt={asset.fileName} loading="lazy" />
                    ) : (
                      <div className="material-image-missing" key={asset.id}>
                        图片缺失
                      </div>
                    ),
                  )}
                </div>
              ) : null}
            </div>
          </article>
        )
      })}
    </div>
  )
}

function randomFloat() {
  if (!globalThis.crypto?.getRandomValues) {
    return Math.random()
  }
  const array = new Uint32Array(1)
  globalThis.crypto.getRandomValues(array)
  return array[0] / 0xffffffff
}

function randomId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID()
  }

  if (globalThis.crypto?.getRandomValues) {
    const bytes = new Uint8Array(16)
    globalThis.crypto.getRandomValues(bytes)
    bytes[6] = (bytes[6] & 0x0f) | 0x40
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(
      16,
      20,
    )}-${hex.slice(20)}`
  }

  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

function LocalImagePreview({ file }: { file: File }) {
  const [source, setSource] = useState('')

  useEffect(() => {
    const objectUrl = URL.createObjectURL(file)
    setSource(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [file])

  return source ? <img src={source} alt={file.name} /> : <div className="material-image-missing">正在读取...</div>
}

type WeightedValue = {
  value: string
  weight: number
}

type WeightedMaterial = WeightedValue & {
  item: MaterialItem
  uniqueKey: string
}

function normalizedWeight(value: unknown) {
  const weight = Number(value)
  if (!Number.isFinite(weight) || weight < 0) return 0
  return Math.round(weight * 1000) / 1000
}

function buildWeightedPool(items: MaterialItem[], groupRatios?: Record<number, number>) {
  return items
    .filter((item) => item.enabled)
    .map((item) => ({
      value: item.value,
      weight: normalizedWeight(item.weight) * normalizedWeight(groupRatios?.[item.groupId] ?? 1),
      item,
      uniqueKey: item.contentHash || `${item.itemType}:${item.value}`,
    }))
    .filter((item) => item.value.trim() && item.weight > 0)
}

function materialsTextForGroup(items: MaterialItem[], groupId: number | null) {
  if (groupId === null) return ''
  return items
    .filter((item) => item.groupId === groupId && item.itemType === 'text')
    .slice()
    .reverse()
    .map((item) => item.value)
    .join('\n')
}

function materialTypeLabel(item: Pick<MaterialItem, 'itemType' | 'value'>) {
  if (item.itemType === 'image') return '单图素材'
  if (item.itemType === 'gallery') return '多图素材'
  if (item.itemType === 'mixed') return '图文素材'
  return item.value.includes('\n') ? '多行文本' : '文本'
}

function isComplexMaterial(item: Pick<MaterialItem, 'itemType' | 'title' | 'value'>) {
  return item.itemType !== 'text' || Boolean(item.title) || /\r|\n/.test(item.value)
}

function materialValuePreview(value: string) {
  return (
    value
      .split(/\r\n|\r|\n/)
      .map((line) => line.trim())
      .find(Boolean) ?? '未命名素材'
  )
}

function complexDraftTitle(draft: ComplexMaterialDraft) {
  if (draft.text) return materialValuePreview(draft.text).slice(0, 80)
  if (draft.images.length === 1) return draft.images[0].name
  if (draft.images.length > 1) return `图片组 ${draft.images.length} 张`
  return '未命名素材'
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function fileToDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(`${reader.result ?? ''}`)
    reader.onerror = () => reject(new Error(`无法读取图片：${file.name}`))
    reader.readAsDataURL(file)
  })
}

function validateMaterialImages(files: File[]) {
  const accepted: File[] = []
  const rejected: string[] = []
  for (const file of files) {
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      rejected.push(`${file.name}（格式不支持）`)
    } else if (file.size > 10 * 1024 * 1024) {
      rejected.push(`${file.name}（超过 10MB）`)
    } else {
      accepted.push(file)
    }
  }
  return {
    accepted,
    warning: rejected.length ? `已跳过：${formatValuePreview(rejected, 4)}` : '',
  }
}

async function materialImagePayloads(files: File[]): Promise<ComplexMaterialPayload['images']> {
  return Promise.all(
    files.map(async (file) => ({
      fileName: file.name,
      mimeType: file.type,
      dataBase64: await fileToDataUrl(file),
    })),
  )
}

function parseMaterialLines(rawText: string) {
  return rawText
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter(Boolean)
}

function formatSaveNotice(addedCount: number, duplicateValues: string[]) {
  const parts: string[] = []
  if (addedCount > 0) {
    parts.push(`已新增 ${addedCount} 条素材`)
  }
  if (duplicateValues.length) {
    parts.push(`已跳过重复 ${duplicateValues.length} 条：${formatValuePreview(duplicateValues)}`)
  }
  return parts.join('；') || '没有新增素材'
}

function formatQuoteSaveNotice(addedCount: number, duplicateValues: string[]) {
  const parts: string[] = []
  if (addedCount > 0) {
    parts.push(`已新增 ${addedCount} 条语录`)
  }
  if (duplicateValues.length) {
    parts.push(`已跳过重复 ${duplicateValues.length} 条：${formatValuePreview(duplicateValues)}`)
  }
  return parts.join('；') || '没有新增语录'
}

function formatValuePreview(values: string[], limit = 8) {
  const preview = values.slice(0, limit).join('、')
  if (values.length <= limit) return preview
  return `${preview} 等 ${values.length} 条`
}

function historySourceName(entry: GenerationHistory) {
  return entry.sourceLabel ?? entry.groupName ?? '未知来源'
}

function memorySourceName(review: MemoryReview) {
  return review.sourceLabel ?? review.groupName ?? '未知来源'
}

function memoryRatingLabel(rating: MemoryRating) {
  return {
    again: '忘记',
    hard: '困难',
    good: '记得',
    easy: '熟练',
  }[rating]
}

function nextMemoryNotifyDateTime(notifyTime = '19:00') {
  const [hour, minute] = /^\d{2}:\d{2}$/.test(notifyTime)
    ? notifyTime.split(':').map(Number)
    : [19, 0]
  const date = new Date()
  date.setDate(date.getDate() + 1)
  date.setHours(hour, minute, 0, 0)
  const pad = (value: number) => value.toString().padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:00`
}

function aggregateWeightedMaterials(items: WeightedMaterial[]) {
  const values = new Map<string, WeightedMaterial>()
  items.forEach((item) => {
    const current = values.get(item.uniqueKey)
    if (current) {
      current.weight += item.weight
    } else {
      values.set(item.uniqueKey, { ...item })
    }
  })
  return [...values.values()]
}

function weightedPick<T extends WeightedValue>(items: T[]) {
  const totalWeight = items.reduce((sum, item) => sum + item.weight, 0)
  let cursor = randomFloat() * totalWeight
  for (const item of items) {
    cursor -= item.weight
    if (cursor <= 0) return item
  }
  return items[items.length - 1]
}

function weightedSampleWithoutRepeat<T extends WeightedValue>(items: T[], count: number) {
  const pool = [...items]
  const selected: T[] = []
  while (selected.length < count && pool.length) {
    const item = weightedPick(pool)
    selected.push(item)
    pool.splice(pool.indexOf(item), 1)
  }
  return selected
}

function formatResult(
  values: string[],
  format: ExtendedOutputFormat,
  includeIndex: boolean,
  outputTemplate: string,
) {
  if (format === 'template') {
    const template = outputTemplate.trim() || DEFAULT_TEMPLATE
    return values
      .map((value, index) =>
        template
          .replaceAll('{序号}', String(index + 1))
          .replaceAll('{内容}', value)
          .replaceAll('{index}', String(index + 1))
          .replaceAll('{value}', value),
      )
      .join('\n')
  }

  if (format === 'table') {
    const rows = values.map((value, index) =>
      includeIndex ? `${index + 1}\t${value}` : value,
    )
    return includeIndex ? ['序号\t内容', ...rows].join('\n') : rows.join('\n')
  }

  const rows = values.map((value, index) => (includeIndex ? `${index + 1}. ${value}` : value))
  if (format === 'comma') return rows.join(', ')
  if (format === 'space') return rows.join(' ')
  if (format === 'tab') return rows.join('\t')
  return rows.join('\n')
}

function parseResultForFullscreen(
  text: string,
  format: ExtendedOutputFormat,
  includeIndex = false,
) {
  const trimmed = text.trim()
  if (!trimmed) return []

  if (includeIndex && format !== 'template' && format !== 'table') {
    const indexedItems = parseIndexedResult(trimmed, format)
    if (indexedItems) return indexedItems
  }

  if (format === 'comma') {
    return trimmed
      .split(',')
      .map((part) => stripResultIndex(part.trim(), includeIndex))
      .filter(Boolean)
  }
  if (format === 'space') {
    return trimmed
      .split(/\s+/)
      .map((part) => stripResultIndex(part, includeIndex))
      .filter(Boolean)
  }
  if (format === 'tab') {
    return trimmed
      .split('\t')
      .map((part) => stripResultIndex(part.trim(), includeIndex))
      .filter(Boolean)
  }

  const lines = trimmed.split(/\r\n|\r|\n/).map((line) => line.trim()).filter(Boolean)
  if (format === 'table' && lines[0]?.startsWith('序号\t')) {
    return lines.slice(1).map((line) => line.replace(/^\d+\t/, '').replace(/\t/g, '  '))
  }
  return lines.map((line) => stripResultIndex(line.replace(/\t/g, '  '), includeIndex))
}

function parseIndexedResult(text: string, format: ExtendedOutputFormat) {
  const normalized = text.replace(/\r\n|\r/g, '\n')
  if (!normalized.startsWith('1. ')) return null

  const delimiter =
    format === 'comma' ? ', ' : format === 'tab' ? '\t' : format === 'lines' ? '\n' : ' '
  const items: string[] = []
  let valueStart = 3
  let index = 2

  while (valueStart <= normalized.length) {
    const marker = `${delimiter}${index}. `
    const markerStart = normalized.indexOf(marker, valueStart)
    if (markerStart < 0) {
      const lastValue = normalized.slice(valueStart).trim()
      if (lastValue) items.push(lastValue)
      break
    }

    const value = normalized.slice(valueStart, markerStart).trim()
    if (value) items.push(value)
    valueStart = markerStart + marker.length
    index += 1
  }

  return items.length ? items : null
}

function stripResultIndex(value: string, includeIndex: boolean) {
  return includeIndex ? value.replace(/^\d+\.\s*/, '').trim() : value
}

function countResultRows(
  text: string,
  format: ExtendedOutputFormat,
  includeIndex = false,
) {
  return parseResultForFullscreen(text, format, includeIndex).length
}

function copyTextWithTemporaryTextarea(text: string) {
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', 'true')
  textarea.style.position = 'fixed'
  textarea.style.left = '-9999px'
  textarea.style.top = '0'
  document.body.appendChild(textarea)
  textarea.focus()
  textarea.select()

  try {
    document.execCommand('copy')
  } finally {
    document.body.removeChild(textarea)
  }
}

function dateStamp() {
  const date = new Date()
  const pad = (value: number) => value.toString().padStart(2, '0')
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('')
}

function errorMessage(error: unknown) {
  if (typeof error === 'string') return error
  if (error instanceof Error) return error.message
  return '操作失败'
}

export default App
