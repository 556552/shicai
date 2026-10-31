import { useCallback, useState } from 'react'

export type LatestSaveResult<T> =
  | { latest: true; value: T }
  | { latest: false; value: null }

/** Serializes full-state saves and only exposes the newest response to the caller. */
export function createLatestSaveQueue<T>() {
  let queue = Promise.resolve()
  let revision = 0
  return async (save: () => Promise<T>): Promise<LatestSaveResult<T>> => {
    const current = ++revision
    const pending = queue.then(save)
    queue = pending.then(() => undefined, () => undefined)
    // 每个补丁的失败都交回调用方提示；后续请求成功不代表前一项也保存成功。
    const value = await pending
    return current === revision ? { latest: true, value } : { latest: false, value: null }
  }
}

export function useLatestSaveQueue<Input, Output>(
  save: (input: Input) => Promise<Output>,
  applyLatest: (value: Output) => unknown,
) {
  const [queue] = useState(() => createLatestSaveQueue<Output>())
  return useCallback(async (input: Input) => {
    const result = await queue(() => save(input))
    if (result.latest) applyLatest(result.value)
    return result.value
  }, [applyLatest, queue, save])
}
