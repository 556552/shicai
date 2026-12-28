import { BookOpen, ChevronDown, ChevronUp } from 'lucide-react'
import { useState } from 'react'
import { DialogPortal, NativeButton, NativeDialog } from '../ui/native'
import { useLearningBackend } from './backendHooks'
import { errorMessage } from './appSupport'
import type { LearningSourceReference as LearningSourceReferenceValue } from './learningTypes'

export function LearningSourceReference({
  sessionId,
  onReveal,
}: {
  sessionId: number
  onReveal: () => void
}) {
  const backend = useLearningBackend()
  const [source, setSource] = useState<LearningSourceReferenceValue | null>(null)
  const [visible, setVisible] = useState(false)
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')

  async function toggleSource() {
    if (visible) {
      setVisible(false)
      return
    }
    if (source) {
      setVisible(true)
      return
    }
    setLoading(true)
    setMessage('')
    try {
      const result = await backend.loadSource(sessionId)
      setSource(result)
      setVisible(true)
      onReveal()
    } catch (error) {
      setMessage(errorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  return (
    <aside className="learning-source-reference" aria-label="原始素材">
      <div>
        <span>
          <BookOpen size={17} />
          <small>先独立作答，需要时再对照原文</small>
        </span>
        <NativeButton
          className="native-action-button"
          type="button"
          aria-expanded={visible}
          onClick={() => void toggleSource()}
          disabled={loading}
        >
          <span>{loading ? '读取中…' : visible ? '隐藏原始素材' : '查看原始素材'}</span>
          {visible ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </NativeButton>
      </div>
      {message ? <p role="alert">{message}</p> : null}
      {visible && source ? (
        <DialogPortal>
          <NativeDialog className="learning-source-reference-dialog" label="参考内容" title="参考内容" onClose={() => setVisible(false)}>
            <section className="learning-source-reference-content">
              <strong>{source.title}</strong>
              <small>查看后关闭，回到原会话步骤</small>
              <pre>{source.content}</pre>
              {source.truncated ? <small>内容较长，这里展示可用于对照的前半部分。</small> : null}
              <NativeButton className="native-action-button primary" type="button" onClick={() => setVisible(false)}>回到当前步骤</NativeButton>
            </section>
          </NativeDialog>
        </DialogPortal>
      ) : null}
    </aside>
  )
}
