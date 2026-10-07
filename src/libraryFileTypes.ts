export type LibraryFilePreviewKind = 'markdown' | 'pdf' | 'image' | 'audio' | 'video' | 'text' | 'archive' | 'download' | 'html'
export type LibraryFilePreviewStatus = 'pending' | 'processing' | 'ready' | 'failed' | 'unsupported'
export type LibraryFile = {
  id: number
  groupId: number
  fileName: string
  mimeType: string
  fileSize: number
  contentHash: string
  relativePath: string
  revision: number
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
  previewKind: LibraryFilePreviewKind
  previewStatus: LibraryFilePreviewStatus
  previewError?: string | null
  originalUrl?: string
  name?: string
  size?: number
  sha256?: string
}

export type LibraryFileResource = {
  id: number
  fileId: number
  role: 'resource' | 'snapshot' | 'preview'
  relativePath: string
  fileName: string
  mimeType: string
  fileSize: number
  url: string
  name?: string
  size?: number
  sha256?: string
}

export type LibraryFileOutlineEntry = {
  id: string
  title: string
  level: number
  parentId?: string | null
  /** PDF uses page:N; Markdown uses line:N; an HTML snapshot may use #anchor. */
  target: string
}

export type LibraryFileDetail = {
  file: LibraryFile
  resources: LibraryFileResource[]
  outline: LibraryFileOutlineEntry[]
  originalUrl: string
  previewUrl?: string | null
  content?: string | null
  readSession?: string
  readSessionTtlMs?: number
  metadata?: { resourceLinks?: Record<string, string>; directories?: string[]; documentOutline?: LibraryFileOutlineEntry[]; primaryRelativePath?: string; archiveWarnings?: string[] }
  preview: {
    kind: LibraryFilePreviewKind
    status: LibraryFilePreviewStatus
    url?: string | null
    error?: string | null
    mimeType?: string
    relativePath?: string
    resourcePath?: string
    textReadable?: boolean
    textMaxBytes?: number
    textEncoding?: string
  }
}

export type LibraryFileListQuery = {
  groupId: number
  query?: string
  limit?: number
  offset?: number
  status?: 'active' | 'deleted' | 'all'
}
export type LibraryFileList = { items: LibraryFile[]; total: number; hasMore: boolean; limit: number; offset: number }
export type LibraryFileUploadResult = { file: LibraryFile; detail?: LibraryFileDetail; resource?: LibraryFileResource; message: string }
export type LibraryFileCapabilities = {
  archiveExternalResources?: boolean
  office?: { available: boolean; version: string; reason: string }
  originalFilesPreserved?: boolean
  officeLayoutNote?: string
  maxFileBytes?: number
  maxBundleBytes?: number
  maxResources?: number
  maxDirectories?: number
  maxTextBytes?: number
  textEncoding?: string
  readSessionTtlMs?: number
  maxZipRestoreBytes?: number
  maxJsonRestoreBytes?: number
  maxBackupFileBytes?: number
  uploadChunkBytes?: number
  supportedPreviewKinds?: LibraryFilePreviewKind[]
}