import { execFileSync } from 'node:child_process'
import { copyFile, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const appIconRoot = path.join(projectRoot, 'apple-client', 'Resources', 'Assets.xcassets', 'AppIcon.appiconset')
const manifestPath = path.join(appIconRoot, 'Contents.json')
const privacyPath = path.join(projectRoot, 'apple-client', 'Resources', 'PrivacyInfo.xcprivacy')
const checkOnly = process.argv.includes('--check')

const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
const images = manifest.images.filter((image) => image.filename)

if (!checkOnly) {
  const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'shicai-apple-assets-'))
  try {
    await mkdir(appIconRoot, { recursive: true })
    const iosSource = await createOpaqueIOSSource(temporaryRoot)
    for (const image of images) await renderImage(image, temporaryRoot, iosSource)
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true })
  }
}

for (const image of images) await validateImage(image)
await validatePrivacyManifest()
console.log(checkOnly ? 'Apple 原生图标与隐私资源检查通过。' : 'Apple 原生图标已生成并验证。')

async function createOpaqueIOSSource(temporaryRoot) {
  const brandSource = path.join(projectRoot, 'public', 'brand-mark.svg')
  const brand = await readFile(brandSource, 'utf8')
  const opaqueBrand = brand.replace(
    '<rect width="512" height="512" rx="114" fill="url(#paper)"/>',
    '<rect width="512" height="512" fill="url(#paper)"/>',
  )
  if (opaqueBrand === brand) throw new Error('无法从唯一品牌源派生 iOS 不透明图标')
  const iosSource = path.join(temporaryRoot, 'AppIcon-iOS.svg')
  await writeFile(iosSource, opaqueBrand)
  return iosSource
}

async function renderImage(image, temporaryRoot, iosSource) {
  const pixels = physicalPixels(image)
  const destination = path.join(appIconRoot, image.filename)
  const source = image.idiom === 'mac'
    ? path.join(projectRoot, 'public', 'brand-mark.svg')
    : iosSource
  const rendered = path.join(temporaryRoot, `${image.filename}.rgba.png`)

  execFileSync('sips', ['-s', 'format', 'png', '-z', `${pixels}`, `${pixels}`, source, '--out', rendered], { stdio: 'ignore' })
  if (image.idiom === 'mac') {
    await copyFile(rendered, destination)
    return
  }

  // Netpbm is a lossless RGB intermediate that strips the alpha channel rejected by App Store Connect.
  const rgb = path.join(temporaryRoot, `${image.filename}.ppm`)
  execFileSync('sips', ['-s', 'format', 'pbm', rendered, '--out', rgb], { stdio: 'ignore' })
  execFileSync('sips', ['-s', 'format', 'png', rgb, '--out', destination], { stdio: 'ignore' })
}

async function validateImage(image) {
  const buffer = await readFile(path.join(appIconRoot, image.filename))
  if (!buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    throw new Error(`AppIcon 不是有效 PNG：${image.filename}`)
  }
  const expected = physicalPixels(image)
  const width = buffer.readUInt32BE(16)
  const height = buffer.readUInt32BE(20)
  if (width !== expected || height !== expected) {
    throw new Error(`AppIcon 物理像素错误：${image.filename} 应为 ${expected}x${expected}，实际为 ${width}x${height}`)
  }
  const colorType = buffer[25]
  if (image.idiom !== 'mac' && ([4, 6].includes(colorType) || hasChunk(buffer, 'tRNS'))) {
    throw new Error(`iOS AppIcon 不得包含 alpha 通道：${image.filename}`)
  }
}

async function validatePrivacyManifest() {
  const privacy = await readFile(privacyPath, 'utf8')
  for (const required of ['NSPrivacyTracking', 'NSPrivacyCollectedDataTypes', 'NSPrivacyAccessedAPICategoryUserDefaults', 'CA92.1']) {
    if (!privacy.includes(required)) throw new Error(`Apple 隐私清单缺少：${required}`)
  }
}

function physicalPixels(image) {
  return Math.round(Number.parseFloat(image.size.split('x')[0]) * Number.parseInt(image.scale, 10))
}

function hasChunk(buffer, expectedType) {
  let offset = 8
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset)
    const type = buffer.toString('ascii', offset + 4, offset + 8)
    if (type === expectedType) return true
    offset += length + 12
  }
  return false
}
