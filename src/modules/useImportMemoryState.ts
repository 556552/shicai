import { useState } from 'react'
import type { ImportPreviewState } from '../importPreview'
import type { LearningConfidence } from './feedbackSystem'
import type {
  ImportCleanupScope,
  ImportReportFilter,
  ImportTaskSession,
} from './importTypes'
import type {
  MemoryCardCandidate,
  MemoryCardDetail,
  MemoryReview,
} from './memoryTypes'
import type { UploadProgress } from './appSupport'

export type MemoryCardManagerState = {
  historyId: number
  candidates: MemoryCardCandidate[]
}

/** 中文注释：导入任务与记忆学习都有独立的长流程状态，集中后便于后续拆分工作区。 */
export function useImportMemoryState() {
  const [tasksSheetOpen, setTasksSheetOpen] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<UploadProgress | null>(null)
  const [preview, setPreview] = useState<ImportPreviewState | null>(null)
  const [sessions, setSessions] = useState<ImportTaskSession[]>([])
  const [taskSearch, setTaskSearch] = useState('')
  const [reportSession, setReportSession] = useState<ImportTaskSession | null>(null)
  const [reportFilter, setReportFilter] = useState<ImportReportFilter>('all')
  const [reportSearch, setReportSearch] = useState('')
  const [cleanupScope, setCleanupScope] = useState<ImportCleanupScope>('finished')
  const [timeline, setTimeline] = useState<MemoryReview[]>([])
  const [timelineTitle, setTimelineTitle] = useState('')
  const [actionNotice, setActionNotice] = useState('')
  const [cardManager, setCardManager] = useState<MemoryCardManagerState | null>(null)
  const [activeReview, setActiveReview] = useState<MemoryReview | null>(null)
  const [reviewDetail, setReviewDetail] = useState<MemoryCardDetail | null>(null)
  const [answerVisible, setAnswerVisible] = useState(false)
  const [confidence, setConfidence] = useState<LearningConfidence | ''>('')
  const [activeFeedbackLoopId, setActiveFeedbackLoopId] = useState<string | null>(null)
  const [studyError, setStudyError] = useState('')
  const [noteDraft, setNoteDraft] = useState('')

  return {
    imports: {
      cleanupScope,
      preview,
      reportFilter,
      reportSearch,
      reportSession,
      sessions,
      setCleanupScope,
      setPreview,
      setReportFilter,
      setReportSearch,
      setReportSession,
      setSessions,
      setTaskSearch,
      setTasksSheetOpen,
      setUploadProgress,
      taskSearch,
      tasksSheetOpen,
      uploadProgress,
    },
    memory: {
      actionNotice,
      activeFeedbackLoopId,
      activeReview,
      answerVisible,
      cardManager,
      confidence,
      noteDraft,
      reviewDetail,
      setActionNotice,
      setActiveFeedbackLoopId,
      setActiveReview,
      setAnswerVisible,
      setCardManager,
      setConfidence,
      setNoteDraft,
      setReviewDetail,
      setStudyError,
      setTimeline,
      setTimelineTitle,
      studyError,
      timeline,
      timelineTitle,
    },
  }
}

export type ImportMemoryState = ReturnType<typeof useImportMemoryState>
