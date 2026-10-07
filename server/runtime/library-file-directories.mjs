import path from 'node:path'
import { safeLibraryRelativePath } from './library-file-archive.mjs'
import { LIBRARY_FILE_MAX_DIRECTORIES } from './library-file-config.mjs'
import { httpError } from '../utils/errors.mjs'

// 显式空目录与文件祖先目录采用一个协议，目录没有尾斜杠，也不允许路径穿越。
export function libraryDirectories(values = [], filePaths = [], maxDirectories = LIBRARY_FILE_MAX_DIRECTORIES) {
  if (!Array.isArray(values) || values.some((value) => typeof value !== 'string')) throw httpError('文件目录元数据无效', 400)
  const result = new Set()
  const add = (value) => {
    let current = safeLibraryRelativePath(value)
    while (current && current !== '.') {
      result.add(current)
      if (result.size > maxDirectories) throw httpError('目录数量超过文件库预算', 413)
      current = path.posix.dirname(current)
    }
  }
  for (const value of values) add(value)
  for (const value of filePaths) { const parent = path.posix.dirname(safeLibraryRelativePath(value)); if (parent !== '.') add(parent) }
  return [...result].sort()
}