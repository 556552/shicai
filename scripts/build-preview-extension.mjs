import { mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { packagePreviewExtension } from '../server/runtime/preview-extension-package.mjs'

const output = fileURLToPath(new URL('../build/preview-extension/', import.meta.url))
const unpacked = path.join(output, 'unpacked')
const { fileName, archive, files } = await packagePreviewExtension()
await mkdir(output, { recursive: true })
// 此目录仅存放生成产物，重建时清理旧文件，避免加载旧版扩展脚本。
await rm(unpacked, { recursive: true, force: true })
await mkdir(unpacked)
await Promise.all(Object.entries(files).map(([name, bytes]) => writeFile(path.join(unpacked, name), bytes)))
await writeFile(path.join(output, fileName), archive)
console.log(`扩展 ZIP：${path.join(output, fileName)}\n可加载目录：${unpacked}`)