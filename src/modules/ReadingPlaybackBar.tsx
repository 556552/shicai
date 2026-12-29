import { type CSSProperties, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Pause, Play, Square, Volume2 } from 'lucide-react'
import { NativeButton } from '../ui/NativeButton'
import { pauseReadingText, resumeReadingText, retryReadingProgress, stopReadingText, useReadingTts } from './readingTts'
import '../styles/apple-reading-playback.css'

export function ReadingPlaybackBar() {
  const playback = useReadingTts()
  const [destination, setDestination] = useState(playbackDestination)
  useEffect(() => {
    // 素材详情和素材库都是 Portal：控制条跟随可见内容，仍处于该弹层的焦点隔离范围。
    const observer = new MutationObserver(() => setDestination(playbackDestination()))
    observer.observe(document.body, { childList: true })
    return () => observer.disconnect()
  }, [])
  if (playback.status === 'idle' && !playback.progressError) return null
  const ratio = playback.textLength ? Math.min(1, Math.max(0, playback.currentOffset / playback.textLength)) : 0
  const percent = Math.round(ratio * 100)
  const controls = (
    <section className="reading-playback-bar" aria-label="持续朗读" style={{ '--p': String(ratio) } as CSSProperties}>
      <Volume2 size={17} aria-hidden="true" />
      <span className="reading-playback-copy"><strong title={playback.title}>{playback.title}</strong><small>{playback.progressError ? '朗读进度未保存' : `${playback.status === 'paused' ? '已暂停' : '正在朗读'} · ${percent}%`}</small></span>
      {playback.progressError ? <NativeButton className="native-action-button compact" onClick={retryReadingProgress} aria-label="重试保存进度" title={playback.progressError}>重试保存进度</NativeButton> : null}
      {playback.status !== 'idle' ? <>
        <NativeButton className="native-icon-action" aria-label={playback.status === 'paused' ? '继续朗读' : '暂停朗读'} onClick={playback.status === 'paused' ? resumeReadingText : pauseReadingText}>{playback.status === 'paused' ? <Play size={17} /> : <Pause size={17} />}</NativeButton>
        <NativeButton className="native-icon-action" aria-label="停止朗读" onClick={stopReadingText}><Square size={16} /></NativeButton>
      </> : null}
    </section>
  )
  return destination ? createPortal(controls, destination) : controls
}

function playbackDestination() {
  return document.querySelector<HTMLElement>('.material-detail-dialog')
    ?? document.querySelector<HTMLElement>('.material-library-dialog')
}