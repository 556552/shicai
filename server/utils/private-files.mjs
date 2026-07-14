import { chmod, mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const PRIVATE_FILE_MODE = 0o600

export async function ensurePrivateFileMode(filePath) {
  await chmod(filePath, PRIVATE_FILE_MODE)
}

export async function writePrivateTextFile(filePath, content) {
  await mkdir(path.dirname(filePath), { recursive: true })
  await writeFile(filePath, content, { mode: PRIVATE_FILE_MODE })
  await ensurePrivateFileMode(filePath)
}
