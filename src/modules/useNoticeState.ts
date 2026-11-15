import { useCallback, useState, type SetStateAction } from 'react'
import type { NoticeTone } from './a11yStatus'

/** 保留字符串 setter 的兼容性；有明确业务语义时一起保存，避免靠文案推断严重程度。 */
export function useNoticeState() {
  const [state, setState] = useState<{ message: string; tone?: NoticeTone; id: number }>({ message: '', id: 0 })
  const setNotice = useCallback((message: SetStateAction<string>, tone?: NoticeTone) => {
    // 同文案也是一次新反馈，给计时器和读屏区域独立身份。
    setState((current) => ({ message: typeof message === 'function' ? message(current.message) : message, tone, id: current.id + 1 }))
  }, [])
  return { notice: state.message, noticeTone: state.tone, noticeId: state.id, setNotice }
}