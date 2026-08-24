import { X } from 'lucide-react'
import { type ReactNode, useEffect, useRef } from 'react'
import { DialogPortal } from './DialogPortal'
import { NativeIconButton } from './NativeIconButton'
import { nativeClassNames } from './nativeClassNames'

export type NativeToastTone = 'status' | 'alert'

export type NativeToastProps = {
  children: ReactNode
  className?: string
  closeLabel?: string
  onClose?: () => void
  tone?: NativeToastTone
}

/**
 * 可堆叠状态条。role 由 tone 决定：普通进度用 status，失败用 alert。
 * 自动消失由调用方节流，避免和 App 里已有的 notice 计时器叠两套。
 */
export function NativeToast({
  children,
  className,
  closeLabel = '关闭',
  onClose,
  tone = 'status',
}: NativeToastProps) {
  return (
    <div
      className={nativeClassNames('native-toast', className)}
      role={tone === 'alert' ? 'alert' : 'status'}
      aria-live="polite"
    >
      <div className="native-toast-body">{children}</div>
      {onClose ? <NativeIconButton icon={<X size={16} />} label={closeLabel} onClick={onClose} /> : null}
    </div>
  )
}

export type NativeToastHostProps = NativeToastProps & {
  open: boolean
}

export function NativeToastHost({ open, ...props }: NativeToastHostProps) {
  if (!open) return null
  return (
    <DialogPortal>
      <div className="native-toast-host">
        <NativeToast {...props} />
      </div>
    </DialogPortal>
  )
}

/** 给调用方复用的自动消失，间隔由调用方传入，不在组件里写死毫秒数。 */
export function useToastAutoDismiss(active: boolean, onClose: () => void, delayMs: number) {
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])
  useEffect(() => {
    if (!active || !Number.isFinite(delayMs) || delayMs <= 0) return
    const timer = window.setTimeout(() => onCloseRef.current(), delayMs)
    return () => window.clearTimeout(timer)
  }, [active, delayMs])
}
