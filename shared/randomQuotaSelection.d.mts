export const RANDOM_QUOTA_MAX_EDGES: number
export const RANDOM_QUOTA_MAX_STEPS: number

export type RandomQuotaCandidate = { uniqueKey: string }
export type RandomQuota<T extends RandomQuotaCandidate> = { count: number; candidates: T[]; label?: string }
export type RandomQuotaBatch<T extends RandomQuotaCandidate> = { quotaIndex: number | null; selections: T[] }

export function selectRandomQuotas<T extends RandomQuotaCandidate>(options: {
  quotas?: RandomQuota<T>[]
  candidates: T[]
  count: number
  allowRepeat?: boolean
  /** 复用调用方的随机源和加权抽样；不重复输入已经按唯一键去重。 */
  sample: (candidates: T[], count: number, allowRepeat: boolean) => T[]
  maxEdges?: number
  maxSteps?: number
}): { selections: T[]; batches: RandomQuotaBatch<T>[] }