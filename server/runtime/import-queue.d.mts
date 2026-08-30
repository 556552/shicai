export type ImportQueueConnection = {
  beginTransaction?: () => Promise<unknown>
  commit?: () => Promise<unknown>
  execute: (sql: string, params: unknown[]) => Promise<unknown>
  rollback?: () => Promise<unknown>
}

export type ImportQueueFailurePolicy = {
  delayMs: number
  nextRetryCount: number
  retryable: boolean
}

export function completeImportSessionIfIdle(
  connection: ImportQueueConnection,
  sessionId: number,
  workerId?: string,
): Promise<boolean>
export function failRunningImportSession(
  connection: ImportQueueConnection,
  sessionId: number,
  error: unknown,
  workerId?: string,
): Promise<ImportQueueFailurePolicy>
export function importBatchClientIds(
  rows: Array<{
    asset_bytes?: number
    client_item_id: string
    compressed_size?: number
    payload_bytes?: number
  }>,
  maxBytes?: number,
): string[]
export function importQueueFailurePolicy(error: unknown, retryCount: number): ImportQueueFailurePolicy
export function recoverKnownImportFailures(connection: ImportQueueConnection): Promise<number>
export function shouldRecoverImportWorker(lockedBy: string | null, workerId?: string): boolean
