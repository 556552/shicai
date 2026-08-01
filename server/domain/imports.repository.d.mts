export type ImportsRepository = {
  cleanup_import_session_staging: (payload: unknown) => Promise<unknown>
  commit_import_session: (payload: unknown, request?: unknown) => Promise<unknown>
  enqueue_import_session: (payload: unknown) => Promise<unknown>
  list_import_sessions: (payload: unknown) => Promise<unknown>
  update_import_session: (payload: unknown) => Promise<unknown>
}

export function createImportsRepository(context: object): ImportsRepository
