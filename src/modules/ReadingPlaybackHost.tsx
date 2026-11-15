import { useEffect, useState } from 'react'
import { DeferredComponent } from '../ui/DeferredComponent'
import { READING_PLAYBACK_STARTED_EVENT, READING_PLAYBACK_STOP_EVENT } from './readingPlaybackEvents'

const loadPlaybackBar = (retry: boolean) => (retry ? import('./ReadingPlaybackBar?retry') : import('./ReadingPlaybackBar'))
  .then((module) => module.ReadingPlaybackBar)

/** 常驻轻量监听；语音控制和样式只在开始朗读后加载。 */
export function ReadingPlaybackHost() {
  const [started, setStarted] = useState(false)
  useEffect(() => {
    const start = () => setStarted(true)
    window.addEventListener(READING_PLAYBACK_STARTED_EVENT, start)
    return () => {
      window.removeEventListener(READING_PLAYBACK_STARTED_EVENT, start)
      window.dispatchEvent(new Event(READING_PLAYBACK_STOP_EVENT))
    }
  }, [])
  return started ? <DeferredComponent load={loadPlaybackBar} componentProps={{}} label="朗读控制" errorClassName="connection-banner" onCancel={() => window.dispatchEvent(new Event(READING_PLAYBACK_STOP_EVENT))} /> : null
}