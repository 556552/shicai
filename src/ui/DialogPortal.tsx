import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

export type DialogPortalProps = {
  children: ReactNode
}

// 中文注释：将弹窗挂到 body，避免 fixed 遮罩被带滤镜的面板祖先限制。
export function DialogPortal({ children }: DialogPortalProps) {
  if (typeof document === 'undefined') return null
  return createPortal(children, document.body)
}
