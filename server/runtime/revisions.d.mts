export type RevisionConflictError = Error & {
  statusCode: 409
  code: 'REVISION_CONFLICT'
  details: {
    target: string
    currentRevision: number
  }
}

export function expectedRevision(value: unknown): number | null
export function revisionConflict(target: string, currentRevision: unknown): RevisionConflictError
