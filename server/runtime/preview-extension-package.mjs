import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { zipSync } from 'fflate'

export const PREVIEW_EXTENSION_FILES = ['manifest.json', 'service-worker.js', 'controller.mjs', 'content-script.js', 'popup.html', 'popup.js', 'popup.css', 'icon-32.png', 'icon-128.png']
const sourceDirectory = fileURLToPath(new URL('../../browser-extension/preview-control/', import.meta.url))

/** 下载与本地打包共用固定白名单；不递归收集测试、文档或本地配置。 */
export async function packagePreviewExtension(directory = sourceDirectory) {
  const entries = await Promise.all(PREVIEW_EXTENSION_FILES.map(async (name) => {
    const bytes = await readFile(path.join(directory, name))
    if (bytes.length > 512 * 1024) throw new Error('扩展源文件超过打包限制')
    return [name, bytes]
  }))
  const files = Object.fromEntries(entries)
  const manifest = JSON.parse(files['manifest.json'].toString('utf8'))
  if (manifest.manifest_version !== 3 || typeof manifest.version !== 'string' || !/^\d+\.\d+\.\d+(?:\.\d+)?$/.test(manifest.version)) throw new Error('扩展清单版本无效')
  // 固定归档时间，使相同源代码生成相同安装包，下载无需单独维护发行目录。
  const archive = Buffer.from(zipSync(Object.fromEntries(entries.map(([name, bytes]) => [name, [bytes, { mtime: new Date(2020, 0, 1) }]])), { level: 6 }))
  return { fileName: `ShicaiPreviewExtension-${manifest.version}.zip`, archive, files }
}