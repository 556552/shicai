import type { BackendRequestOptions } from '../backend'
import type { RandomItemStats } from '../randomEngine'

/** 中文注释：按统计协议的单次 ID 上限分批；候选池可更大，不能截断或把展示页当完整统计。 */
export async function loadRandomItemStats(
  itemIds: number[],
  readBatch: (ids: number[], options?: BackendRequestOptions) => Promise<Record<string, RandomItemStats>>,
  options?: BackendRequestOptions,
) {
  const ids = [...new Set(itemIds)]
  const stats: Record<string, RandomItemStats> = {}
  for (let offset = 0; offset < ids.length; offset += 50_000) {
    if (options?.signal?.aborted) throw new DOMException('已取消操作', 'AbortError')
    const batch = await readBatch(ids.slice(offset, offset + 50_000), options)
    if (!batch || typeof batch !== 'object' || Array.isArray(batch)) throw new Error('随机统计响应格式不正确，请更新服务端后重试')
    Object.assign(stats, batch)
  }
  return stats
}