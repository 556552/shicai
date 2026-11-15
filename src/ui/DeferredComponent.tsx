import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { NativeButton } from './NativeButton'
import { loadDeferredModule } from './deferredModule'

export type DeferredComponentProps<Props extends object> = {
  load: (retry: boolean) => Promise<ComponentType<Props>>
  componentProps: Props
  label: string
  fallback?: ReactNode
  errorClassName?: string
  /** 弹层可把失败与重试保留在自己的外壳内；null 表示备用加载也已失败。 */
  errorFallback?: (retry: (() => void) | null) => ReactNode
  onCancel?: () => void
  /** 弹层恢复前交回原入口，避免把即将卸载的重试按钮当作关闭焦点。 */
  restoreFocusOnRetry?: boolean
}

// 仅按稳定加载函数缓存成功的组件定义；关闭重开复用已恢复模块，不保留用户状态或失败。
const resolvedComponents = new WeakMap<object, unknown>()

/** 动态请求失败留在当前入口；只尝试一个固定备用模块身份，不卸载外层手工草稿。 */
export function DeferredComponent<Props extends object>({ load, componentProps, label, fallback, errorClassName, errorFallback, onCancel, restoreFocusOnRetry = false }: DeferredComponentProps<Props>) {
  const [opener] = useState(() => restoreFocusOnRetry && typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null)
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<{ Component: ComponentType<Props> | null; failed: boolean }>(() => ({ Component: (resolvedComponents.get(load) as ComponentType<Props> | undefined) ?? null, failed: false }))
  useEffect(() => {
    let active = true
    void loadDeferredModule(() => {
      const Component = resolvedComponents.get(load) as ComponentType<Props> | undefined
      return Component ? Promise.resolve(Component) : load(attempt > 0)
    }).then(
      (Component) => {
        resolvedComponents.set(load, Component)
        if (active) {
          // 仅显式弹层的成功重试交接焦点；后台预取及已取消的请求不影响当前输入。
          if (attempt > 0 && restoreFocusOnRetry && opener?.isConnected) opener.focus({ preventScroll: true })
          setState({ Component, failed: false })
        }
      },
      () => { if (active) setState({ Component: null, failed: true }) },
    )
    // import 不能中断；卸载只停止写状态，错误监听由本次 Promise settle 后清理。
    return () => { active = false }
  }, [load, attempt, opener, restoreFocusOnRetry])
  if (state.Component) {
    const Component = state.Component
    return <Component {...componentProps} />
  }
  if (!state.failed) return fallback ?? <span role="status">正在加载{label}…</span>
  const retry = attempt ? null : () => { setState({ Component: null, failed: false }); setAttempt(1) }
  if (errorFallback) return errorFallback(retry)
  return <span role="status" className={errorClassName}>{label}{attempt ? '仍无法加载，当前页面会保留文本。刷新前请先复制需要保留的内容。' : '暂时无法加载，请重试。'} {!attempt ? <NativeButton className="native-action-button" onClick={retry ?? undefined}>重试加载{label}</NativeButton> : null}{onCancel ? <NativeButton className="native-action-button" onClick={onCancel}>取消</NativeButton> : null}</span>
}