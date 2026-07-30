export type CodeRepositoryDifferenceSummary = {
  addedFiles: number
  removedFiles: number
  changedFiles: number
  addedSymbols: number
  removedSymbols: number
  changedSymbols: number
}

export type CodeRepositoryChunk = {
  id: string
  stableKey: string
  kind: string
  symbolName: string | null
  title: string
  text: string
  filePath: string
  language: string
  startLine: number
  endLine: number
  contentHash: string
  sourceLabel: string
  sourceMeta: Record<string, unknown>
}

export type CodeRepositorySnapshotResult = {
  version: number
  snapshot: {
    id: string
    sourceKey: string
    sourceKind: 'local' | 'remote'
    source: string
    repositoryName: string
    ref: string
    commitSha: string
    capturedAt: string
    fileCount: number
    chunkCount: number
    totalBytes: number
    artifact: {
      kind: string
      fileName: string
      fileSize: number
      contentHash: string
    }
  }
  chunks: CodeRepositoryChunk[]
  difference: {
    changed: boolean
    summary: CodeRepositoryDifferenceSummary
  }
  warnings: string[]
  cached: boolean
}

export type CodeRepositorySnapshotRequest = {
  source: string
  ref?: string
  options?: {
    splitMode?: 'symbol' | 'file'
    includeGlobs?: string[]
    excludeGlobs?: string[]
    extensions?: string[]
    maxChunkChars?: number
    includeGenerated?: boolean
  }
  limits?: {
    maxFiles?: number
    maxFileBytes?: number
    maxTotalBytes?: number
    maxArchiveBytes?: number
    maxChunks?: number
    gitTimeoutMs?: number
  }
}

export type CodeRepositoryPreviewBlock = {
  id: string
  title: string
  text: string
  sourceLabel: string
  sourceMeta: Record<string, unknown>
}

export function codeRepositoryPreviewBlocks(result: CodeRepositorySnapshotResult): CodeRepositoryPreviewBlock[] {
  const chunks = Array.isArray(result?.chunks) ? result.chunks : []
  return chunks
    .filter((chunk) => chunk && typeof chunk === 'object' && chunk.text.trim())
    .map((chunk) => ({
      id: chunk.id,
      title: chunk.title,
      text: chunk.text,
      sourceLabel: chunk.sourceLabel,
      sourceMeta: {
        ...(chunk.sourceMeta ?? {}),
        sourceType: 'code-repository',
        sourceSnapshotId: result.snapshot.id,
        repositoryCommit: result.snapshot.commitSha,
      },
    }))
}

export function codeRepositoryImportStatus(result: CodeRepositorySnapshotResult) {
  const snapshot = result.snapshot
  const difference = result.difference?.summary
  const warning = result.warnings?.length ? `；${result.warnings[0]}` : ''
  const change = result.difference?.changed && difference
    ? `；相比上次快照：文件 +${difference.addedFiles}/-${difference.removedFiles}/改${difference.changedFiles}，符号 +${difference.addedSymbols}/-${difference.removedSymbols}/改${difference.changedSymbols}`
    : ''
  return `已快照 ${snapshot.repositoryName}@${snapshot.commitSha.slice(0, 12)}，读取 ${snapshot.fileCount} 个文件并拆分为 ${snapshot.chunkCount} 块${change}${warning}`
}
