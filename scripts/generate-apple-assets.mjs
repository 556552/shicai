import { execFileSync } from 'node:child_process'
import { copyFile, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defaultSemanticColorPair } from './apple-semantic-colors.mjs'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const appIconRoot = path.join(projectRoot, 'apple-client', 'Resources', 'Assets.xcassets', 'AppIcon.appiconset')
const manifestPath = path.join(appIconRoot, 'Contents.json')
const privacyPath = path.join(projectRoot, 'apple-client', 'Resources', 'PrivacyInfo.xcprivacy')
const checkOnly = process.argv.includes('--check')
const syncColorsOnly = process.argv.includes('--sync-colors')
if (checkOnly && syncColorsOnly) throw new Error('--check 与 --sync-colors 不能同时使用')

const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
const images = manifest.images.filter((image) => image.filename)

if (!checkOnly && !syncColorsOnly) {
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
await validateSemanticColors()
console.log(checkOnly ? 'Apple 原生图标、语义色与隐私资源检查通过。' : syncColorsOnly ? 'Apple 原生默认语义色已同步，图标与隐私资源检查通过。' : 'Apple 原生图标与默认语义色已生成，隐私资源已验证。')

async function validateSemanticColors() {
  // 复用现有原生色源，按 Web 默认角色同步与核对，避免 App 与 Swift 包行为分叉。
  let [tokens, source, accentText] = await Promise.all([
    readFile(path.join(projectRoot, 'src/styles/apple-tokens.css'), 'utf8'),
    readFile(path.join(projectRoot, 'apple-client/Sources/ShicaiAppleUI/AppleSemanticColor.swift'), 'utf8'),
    readFile(path.join(projectRoot, 'apple-client/Resources/Assets.xcassets/AccentColor.colorset/Contents.json'), 'utf8'),
  ])
  const originalSource = source
  const originalAccentText = accentText
  const pair = (token) => defaultSemanticColorPair(tokens, token)
  const roles = [['actionFill', 'action-primary'], ['actionText', 'action-on-soft'], ['success', 'status-success'], ['warning', 'status-warning'], ['danger', 'destructive']]
  const accent = JSON.parse(accentText)
  if (!checkOnly) {
    // 只同步普通双色，保留既有高对比度变体与原文件格式；不触碰截图基线。
    for (const [property, token] of roles) {
      const colors = pair(token)
      const declaration = new RegExp(`(static let ${property} = adaptive\\(light: )0x[0-9a-f]{6}(, dark: )0x[0-9a-f]{6}`, 'i')
      if (!declaration.test(source)) throw new Error(`Apple 语义色缺少属性：${property}`)
      source = source.replace(declaration, (_, before, between) => `${before}0x${colors[0]}${between}0x${colors[1]}`)
    }
    let variantIndex = 0
    accentText = accentText.replace(/("components"\s*:\s*\{)([^}]+)(\})/g, (match, before, components, after) => {
      const entry = accent.colors[variantIndex++]
      if (entry.appearances?.some(({ appearance, value }) => appearance === 'contrast' && value === 'high')) return match
      const dark = entry.appearances?.some(({ appearance, value }) => appearance === 'luminosity' && value === 'dark')
      const color = pair('action-primary')[dark ? 1 : 0]
      return before + components.replace(/("(red|green|blue)"\s*:\s*")[^"]+("|$)/g, (_, prefix, channel, suffix) => {
        const index = { red: 0, green: 2, blue: 4 }[channel]
        const value = `0x${color.slice(index, index + 2).toUpperCase()}`
        entry.color.components[channel] = value
        return `${prefix}${value}${suffix}`
      }) + after
    })
  }
  const componentByte = (value) => {
    const number = typeof value === 'string' && /^0x[0-9a-f]{2}$/i.test(value) ? Number.parseInt(value.slice(2), 16) : Math.round(Number(value) * 255)
    if (!Number.isInteger(number) || number < 0 || number > 255) throw new Error('Apple AccentColor 分量无效')
    return number.toString(16).padStart(2, '0')
  }
  const variants = accent.colors.map((entry) => {
    const dark = entry.appearances?.some((appearance) => appearance.appearance === 'luminosity' && appearance.value === 'dark') ?? false
    const high = entry.appearances?.some((appearance) => appearance.appearance === 'contrast' && appearance.value === 'high') ?? false
    const components = entry.color?.components ?? {}
    if (entry.color?.['color-space'] !== 'srgb' || Number(components.alpha) !== 1) throw new Error('Apple AccentColor 必须为不透明 sRGB')
    return { dark, high, hex: ['red', 'green', 'blue'].map((key) => componentByte(components[key])).join('') }
  })
  const expectedActions = pair('action-primary')
  for (const dark of [false, true]) {
    const normal = variants.filter((variant) => variant.dark === dark && !variant.high)
    if (normal.length !== 1 || normal[0].hex !== expectedActions[dark ? 1 : 0]) throw new Error('Apple 普通操作色必须与 Web semantic-action-primary 对齐')
    if (variants.filter((variant) => variant.dark === dark && variant.high).length !== 1) throw new Error('Apple AccentColor 缺少提高对比度外观')
  }
  for (const [property, token] of roles) {
    const match = source.match(new RegExp(`static let ${property} = adaptive\\(light: 0x([0-9a-f]{6}), dark: 0x([0-9a-f]{6}), increasedLight: 0x[0-9a-f]{6}, increasedDark: 0x[0-9a-f]{6}\\)`, 'i'))
    if (!match || match.slice(1).some((hex, index) => hex.toLowerCase() !== pair(token)[index])) throw new Error(`Apple ${property} 必须与 Web ${token} 普通双色对齐并保留提高对比度外观`)
  }
  if (!checkOnly) {
    if (source !== originalSource) await writeFile(path.join(projectRoot, 'apple-client/Sources/ShicaiAppleUI/AppleSemanticColor.swift'), source)
    if (accentText !== originalAccentText) await writeFile(path.join(projectRoot, 'apple-client/Resources/Assets.xcassets/AccentColor.colorset/Contents.json'), accentText)
  }
}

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
