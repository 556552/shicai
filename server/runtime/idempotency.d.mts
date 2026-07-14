interface MutationConnection {
  execute(sql: string, values?: unknown[]): Promise<unknown>
  query(sql: string, values?: unknown[]): Promise<unknown>
}

export function normalizeClientRequestId(value: unknown): string

export function mutationRequestAlreadyApplied(
  conn: MutationConnection,
  options: {
    requestId: string
    commandName: string
    requestHash: string
  },
): Promise<boolean>
