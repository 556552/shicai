function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return Boolean(value) && (typeof value === 'object' || typeof value === 'function')
    && typeof (value as { then?: unknown }).then === 'function'
}

function reportUiActionError(error: unknown) {
  if (typeof globalThis.reportError === 'function') globalThis.reportError(error)
  else console.error('Native UI action failed', error)
}

/** 中文注释：原生 UI 控件统一接住异步业务动作，并把意外拒绝交给全局错误监控。 */
export function runUiAction(action: () => unknown) {
  try {
    const result = action()
    if (isPromiseLike(result)) void Promise.resolve(result).catch(reportUiActionError)
  } catch (error) {
    reportUiActionError(error)
  }
}

export function uiAction<Arguments extends unknown[]>(action: (...arguments_: Arguments) => unknown) {
  return (...arguments_: Arguments) => runUiAction(() => action(...arguments_))
}
