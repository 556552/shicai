import { useCallback, useRef, useState } from 'react'

export type CurrentGenerationCommand = {
  run: () => unknown
  disabledReason: string | null
  summary: string
  target: 'category' | 'library' | 'module' | 'content'
}

export type CurrentGenerationCommandContext = Omit<CurrentGenerationCommand, 'run'>

/** 交互入口共享当前步骤；执行闭包保持最新，状态只发布可展示的元数据。 */
export function useCurrentGenerationCommand() {
  const current = useRef<CurrentGenerationCommand | null>(null)
  const [status, setStatus] = useState<CurrentGenerationCommandContext | null>(null)
  const register = useCallback((command: CurrentGenerationCommand | null) => {
    current.current = command
    const next = command ? { disabledReason: command.disabledReason, summary: command.summary, target: command.target } : null
    setStatus((previous) => previous?.disabledReason === next?.disabledReason && previous?.summary === next?.summary && previous?.target === next?.target ? previous : next)
  }, [])
  const execute = useCallback(async () => {
    const command = current.current
    if (!command) return false
    // 已选步骤即使暂不可执行，也不能回退到另一个素材来源。
    if (!command.disabledReason) await command.run()
    return true
  }, [])
  return { register, execute, status }
}