import path from 'node:path'
import { dataDir } from './config.mjs'
import { readNumberEnv } from '../utils/numbers.mjs'

// 中文注释：原文件、解包和转换各自有预算，避免为了大文件放宽通用 JSON 或图片上传限制。
export const LIBRARY_FILE_ROOT = path.join(dataDir, 'uploads', 'library-files')
export const LIBRARY_FILE_STAGING_ROOT = path.join(dataDir, 'tmp', 'library-files')
export const LIBRARY_FILE_MAX_BYTES = readNumberEnv('LIBRARY_FILE_MAX_BYTES', 256 * 1024 * 1024, { integer: true, min: 1024 })
export const LIBRARY_FILE_QUOTA_BYTES = readNumberEnv('LIBRARY_FILE_QUOTA_BYTES', 0, { integer: true, min: 0 })
export const LIBRARY_FILE_DISK_WATERMARK_BYTES = readNumberEnv('LIBRARY_FILE_DISK_WATERMARK_BYTES', 512 * 1024 * 1024, { integer: true, min: 0 })
export const LIBRARY_FILE_BUNDLE_MAX_BYTES = readNumberEnv('LIBRARY_FILE_BUNDLE_MAX_BYTES', 512 * 1024 * 1024, { integer: true, min: 1024 })
export const LIBRARY_FILE_MAX_RESOURCES = readNumberEnv('LIBRARY_FILE_MAX_RESOURCES', 5000, { integer: true, min: 1, max: 50_000 })
export const LIBRARY_FILE_TEXT_MAX_BYTES = readNumberEnv('LIBRARY_FILE_TEXT_MAX_BYTES', 8 * 1024 * 1024, { integer: true, min: 1024 })
export const LIBRARY_FILE_CONVERSION_TIMEOUT_MS = readNumberEnv('LIBRARY_FILE_CONVERSION_TIMEOUT_MS', 120_000, { integer: true, min: 1000 })
export const LIBRARY_FILE_PREVIEW_CONCURRENCY = readNumberEnv('LIBRARY_FILE_PREVIEW_CONCURRENCY', 1, { integer: true, min: 1, max: 8 })
export const LIBRARY_FILE_PREVIEW_QUEUE_LIMIT = readNumberEnv('LIBRARY_FILE_PREVIEW_QUEUE_LIMIT', 100, { integer: true, min: 1, max: 10_000 })
export const LIBRARY_FILE_PREVIEW_POLL_MS = readNumberEnv('LIBRARY_FILE_PREVIEW_POLL_MS', 5000, { integer: true, min: 250, max: 60_000 })
export const LIBRARY_FILE_ARCHIVE_EXTERNAL = !/^(0|false|no)$/i.test(process.env.LIBRARY_FILE_ARCHIVE_EXTERNAL ?? '1')
export const LIBRARY_FILE_EXTERNAL_MAX_BYTES = readNumberEnv('LIBRARY_FILE_EXTERNAL_MAX_BYTES', 10 * 1024 * 1024, { integer: true, min: 1024 })
export const LIBRARY_FILE_EXTERNAL_TIMEOUT_MS = readNumberEnv('LIBRARY_FILE_EXTERNAL_TIMEOUT_MS', 15_000, { integer: true, min: 1000, max: 60_000 })
export const LIBRARY_FILE_EXTERNAL_ARCHIVE_TIMEOUT_MS = readNumberEnv('LIBRARY_FILE_EXTERNAL_ARCHIVE_TIMEOUT_MS', 30_000, { integer: true, min: 1000, max: 600_000 })
export const LIBRARY_FILE_EXTERNAL_CONCURRENCY = readNumberEnv('LIBRARY_FILE_EXTERNAL_CONCURRENCY', 4, { integer: true, min: 1, max: 8 })
export const LIBRARY_FILE_OFFICE_EXECUTABLE = process.env.LIBRARY_FILE_OFFICE_EXECUTABLE || 'soffice'
export const LIBRARY_FILE_MAX_DIRECTORIES = readNumberEnv('LIBRARY_FILE_MAX_DIRECTORIES', LIBRARY_FILE_MAX_RESOURCES, { integer: true, min: 1, max: 50_000 })
export const LIBRARY_FILE_TEXT_ENCODING = process.env.LIBRARY_FILE_TEXT_ENCODING || 'utf-8'
export const LIBRARY_FILE_ZIP_ENCODING = process.env.LIBRARY_FILE_ZIP_ENCODING || 'gbk'
export const LIBRARY_FILE_READ_SESSION_TTL_MS = readNumberEnv('LIBRARY_FILE_READ_SESSION_TTL_MS', 15 * 60 * 1000, { integer: true, min: 60_000, max: 24 * 60 * 60 * 1000 })
export const LIBRARY_FILE_PREVIEW_TICKET_TTL_MS = readNumberEnv('LIBRARY_FILE_PREVIEW_TICKET_TTL_MS', 5 * 60 * 1000, { integer: true, min: 30_000, max: 60 * 60 * 1000 })
export const LIBRARY_FILE_READ_SESSION_LIMIT = readNumberEnv('LIBRARY_FILE_READ_SESSION_LIMIT', 10_000, { integer: true, min: 1, max: 100_000 })
export const LIBRARY_FILE_READ_SESSIONS_PER_FILE = readNumberEnv('LIBRARY_FILE_READ_SESSIONS_PER_FILE', 64, { integer: true, min: 1, max: 1000 })