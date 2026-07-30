import { describe, expect, it } from 'vitest'
import {
  codeRepositoryImportStatus,
  codeRepositoryPreviewBlocks,
  type CodeRepositorySnapshotResult,
} from './codeRepositoryImport'

const result: CodeRepositorySnapshotResult = {
  version: 1,
  snapshot: {
    id: 'snapshot-1',
    sourceKey: 'source-1',
    sourceKind: 'remote',
    source: 'https://example.com/repository.git',
    repositoryName: 'repository',
    ref: 'main',
    commitSha: '1234567890abcdef',
    capturedAt: '2026-07-30T00:00:00.000Z',
    fileCount: 1,
    chunkCount: 1,
    totalBytes: 100,
    artifact: { kind: 'git-archive', fileName: 'repository.tar.gz', fileSize: 80, contentHash: 'hash' },
  },
  chunks: [{
    id: 'chunk-1',
    stableKey: 'src/a.ts:function:a:1',
    kind: 'function',
    symbolName: 'a',
    title: '函数 a · src/a.ts',
    text: '```ts\nfunction a() {}\n```',
    filePath: 'src/a.ts',
    language: 'typescript',
    startLine: 1,
    endLine: 1,
    contentHash: 'chunk-hash',
    sourceLabel: 'repository/src/a.ts:1',
    sourceMeta: { sourceType: 'code-repository' },
  }],
  difference: {
    changed: true,
    summary: {
      addedFiles: 1,
      removedFiles: 0,
      changedFiles: 0,
      addedSymbols: 1,
      removedSymbols: 0,
      changedSymbols: 0,
    },
  },
  warnings: [],
  cached: false,
}

describe('code repository import mapping', () => {
  it('keeps snapshot and commit identity on every preview block', () => {
    expect(codeRepositoryPreviewBlocks(result)[0]).toMatchObject({
      id: 'chunk-1',
      sourceMeta: {
        sourceType: 'code-repository',
        sourceSnapshotId: 'snapshot-1',
        repositoryCommit: '1234567890abcdef',
      },
    })
  })

  it('summarizes repository and diff details for the import dialog', () => {
    expect(codeRepositoryImportStatus(result)).toContain('repository@1234567890ab')
    expect(codeRepositoryImportStatus(result)).toContain('文件 +1/-0/改0')
  })
})
