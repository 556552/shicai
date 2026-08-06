import { chmod, mkdir, open, rename, unlink, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import path from 'node:path'

const PRIVATE_FILE_MODE = 0o600

async function syncDirectory(directory) {
  let handle
  try {
    handle = await open(directory, 'r')
    await handle.sync()
  } catch (error) {
    // Windows 和部分网络文件系统不支持目录 fsync；文件本身仍已完整同步并原子替换。
    if (!['EACCES', 'EINVAL', 'EISDIR', 'ENOTSUP', 'EPERM'].includes(error?.code)) throw error
  } finally {
    if (handle) await handle.close().catch(() => undefined)
  }
}

export async function ensurePrivateFileMode(filePath) {
  await chmod(filePath, PRIVATE_FILE_MODE)
}

export async function writePrivateTextFile(filePath, content) {
  await mkdir(path.dirname(filePath), { recursive: true })
  await writeFile(filePath, content, { mode: PRIVATE_FILE_MODE })
  await ensurePrivateFileMode(filePath)
}

export async function writePrivateTextFileAtomic(filePath, content) {
  return writePrivateFileAtomic(filePath, content)
}

export async function writePrivateFileAtomic(filePath, content) {
  const directory = path.dirname(filePath)
  const temporaryPath = path.join(
    directory,
    `.${path.basename(filePath)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`,
  )
  await mkdir(directory, { recursive: true })
  try {
    const handle = await open(temporaryPath, 'wx', PRIVATE_FILE_MODE)
    try {
      await handle.writeFile(content)
      await handle.chmod(PRIVATE_FILE_MODE)
      await handle.sync()
    } finally {
      await handle.close()
    }
    // 中文注释：同目录 rename 保证读者只会看到旧文件或完整新文件，不会看到半写内容。
    await rename(temporaryPath, filePath)
    await ensurePrivateFileMode(filePath)
    await syncDirectory(directory)
  } finally {
    await unlink(temporaryPath).catch(() => undefined)
  }
}
