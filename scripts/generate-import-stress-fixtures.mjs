import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const DEFAULTS = {
  outDir: path.resolve('test-results/import-stress-fixtures'),
  textCount: 2500,
  smallImageCount: 2500,
  largeImageCount: 500,
  pdfPages: 300,
  smallWidth: 64,
  smallHeight: 64,
  largeWidth: 1400,
  largeHeight: 900,
  dryRun: false,
}

const CRC_TABLE = Array.from({ length: 256 }, /* 中文注释：是什么：from 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 from 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ (_, index) => {
  let value = index
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  }
  return value >>> 0
})

const options = parseArgs(process.argv.slice(2))

if (options.dryRun) {
  console.log(JSON.stringify(plan(options), null, 2))
  process.exit(0)
}

fs.mkdirSync(options.outDir, { recursive: true })
fs.mkdirSync(path.join(options.outDir, 'images-small'), { recursive: true })
fs.mkdirSync(path.join(options.outDir, 'images-large'), { recursive: true })
fs.mkdirSync(path.join(options.outDir, 'pdf'), { recursive: true })

writeTextFixture(path.join(options.outDir, '2500-text.md'), options.textCount)
writeImageFixtures(path.join(options.outDir, 'images-small'), options.smallImageCount, options.smallWidth, options.smallHeight, 'small')
writeImageFixtures(path.join(options.outDir, 'images-large'), options.largeImageCount, options.largeWidth, options.largeHeight, 'large')
writePdf(path.join(options.outDir, '300-pages.pdf'), { pages: options.pdfPages, pageSize: [595, 842], label: '压力测试 PDF' })
writePdf(path.join(options.outDir, 'pdf', 'blank-pages.pdf'), { pages: 12, pageSize: [595, 842], blank: true, label: '空白页 PDF' })
writePdf(path.join(options.outDir, 'pdf', 'landscape.pdf'), { pages: 24, pageSize: [842, 595], label: '横向 PDF' })
writeDamagedPdf(path.join(options.outDir, 'pdf', 'damaged.pdf'))
writeEncryptedLikePdf(path.join(options.outDir, 'pdf', 'encrypted.pdf'))
writeManifest(path.join(options.outDir, 'manifest.json'), plan(options))

console.log(`Import stress fixtures written to ${options.outDir}`)

// 中文注释：是什么：parseArgs 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 parseArgs 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function parseArgs(args) {
  const next = { ...DEFAULTS }
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === '--dry-run') {
      next.dryRun = true
      continue
    }
    if (arg === '--quick') {
      next.textCount = 50
      next.smallImageCount = 50
      next.largeImageCount = 10
      next.pdfPages = 20
      continue
    }
    const value = args[index + 1]
    if (arg === '--out' && value) next.outDir = path.resolve(value)
    else if (arg === '--text-count' && value) next.textCount = positiveInt(value, next.textCount)
    else if (arg === '--small-count' && value) next.smallImageCount = positiveInt(value, next.smallImageCount)
    else if (arg === '--large-count' && value) next.largeImageCount = positiveInt(value, next.largeImageCount)
    else if (arg === '--pdf-pages' && value) next.pdfPages = positiveInt(value, next.pdfPages)
    else continue
    index += 1
  }
  return next
}

// 中文注释：是什么：positiveInt 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 positiveInt 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function positiveInt(value, fallback) {
  const parsed = Number.parseInt(value, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

// 中文注释：是什么：plan 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 plan 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function plan(config) {
  return {
    outDir: config.outDir,
    samples: {
      markdownTextItems: config.textCount,
      smallImages: config.smallImageCount,
      largeImages: config.largeImageCount,
      pdfPages: config.pdfPages,
      damagedPdf: true,
      encryptedPdf: true,
      blankPdf: true,
      landscapePdf: true,
    },
    imageSizes: {
      small: `${config.smallWidth}x${config.smallHeight}`,
      large: `${config.largeWidth}x${config.largeHeight}`,
    },
    notes: [
      '默认规模会生成大量图片文件，建议在压测机器或临时目录运行。',
      'large 图片使用无压缩 PNG，主要用于请求体、磁盘水位和缩略图治理压测。',
    ],
  }
}

// 中文注释：是什么：writeTextFixture 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 writeTextFixture 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function writeTextFixture(filePath, count) {
  const chunks = []
  for (let index = 1; index <= count; index += 1) {
    chunks.push([
      `## 压测文本 ${index}`,
      `这是第 ${index} 条 Markdown 导入压测素材，用于验证 2500 条文本拆分、乱序、保存和搜索。`,
      `- 来源: stress-text-${index}`,
      `- 章节: ${Math.ceil(index / 100)}`,
      '',
    ].join('\n'))
  }
  fs.writeFileSync(filePath, chunks.join('\n'), 'utf8')
}

// 中文注释：是什么：writeImageFixtures 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 writeImageFixtures 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function writeImageFixtures(dir, count, width, height, prefix) {
  for (let index = 1; index <= count; index += 1) {
    const fileName = `${prefix}-${String(index).padStart(4, '0')}.png`
    fs.writeFileSync(path.join(dir, fileName), createPng(width, height, index, prefix === 'large'))
    if (index % 100 === 0) console.log(`${prefix} images ${index}/${count}`)
  }
}

// 中文注释：是什么：createPng 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 createPng 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function createPng(width, height, seed, storeOnly) {
  const rowBytes = width * 4 + 1
  const raw = Buffer.alloc(rowBytes * height)
  let state = seed >>> 0
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * rowBytes
    raw[rowStart] = 0
    for (let x = 0; x < width; x += 1) {
      state = (1664525 * state + 1013904223) >>> 0
      const offset = rowStart + 1 + x * 4
      raw[offset] = (state + x) & 255
      raw[offset + 1] = ((state >>> 8) + y) & 255
      raw[offset + 2] = ((state >>> 16) + seed) & 255
      raw[offset + 3] = 255
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', Buffer.concat([
      uint32(width),
      uint32(height),
      Buffer.from([8, 6, 0, 0, 0]),
    ])),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: storeOnly ? 0 : 6 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

// 中文注释：是什么：pngChunk 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pngChunk 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function pngChunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii')
  return Buffer.concat([
    uint32(data.length),
    typeBuffer,
    data,
    uint32(crc32(Buffer.concat([typeBuffer, data]))),
  ])
}

// 中文注释：是什么：uint32 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 uint32 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function uint32(value) {
  const buffer = Buffer.alloc(4)
  buffer.writeUInt32BE(value >>> 0, 0)
  return buffer
}

// 中文注释：是什么：crc32 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 crc32 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

// 中文注释：是什么：writePdf 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 writePdf 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function writePdf(filePath, config) {
  const [width, height] = config.pageSize
  const objects = []
  const pageIds = []
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>'
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  for (let page = 1; page <= config.pages; page += 1) {
    const pageId = objects.length
    const contentId = pageId + 1
    const text = config.blank ? '' : `BT /F1 14 Tf 72 ${Math.max(72, height - 92)} Td (${pdfText(`${config.label} ${page}`)}) Tj ET`
    objects[pageId] = `<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 3 0 R >> >> /MediaBox [0 0 ${width} ${height}] /Contents ${contentId} 0 R >>`
    objects[contentId] = `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`
    pageIds.push(`${pageId} 0 R`)
  }
  objects[2] = `<< /Type /Pages /Kids [${pageIds.join(' ')}] /Count ${pageIds.length} >>`
  fs.writeFileSync(filePath, buildPdf(objects), 'binary')
}

// 中文注释：是什么：writeDamagedPdf 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 writeDamagedPdf 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function writeDamagedPdf(filePath) {
  fs.writeFileSync(filePath, '%PDF-1.4\n1 0 obj\n<< /Type /Catalog\n', 'binary')
}

// 中文注释：是什么：writeEncryptedLikePdf 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 writeEncryptedLikePdf 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function writeEncryptedLikePdf(filePath) {
  const objects = []
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>'
  objects[2] = '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'
  objects[3] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>'
  objects[4] = '<< /Filter /Standard /V 1 /R 2 /O <0000000000000000000000000000000000000000000000000000000000000000> /U <0000000000000000000000000000000000000000000000000000000000000000> /P -4 >>'
  fs.writeFileSync(filePath, buildPdf(objects, ' /Encrypt 4 0 R'), 'binary')
}

// 中文注释：是什么：buildPdf 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 buildPdf 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function buildPdf(objects, trailerExtra = '') {
  const parts = ['%PDF-1.4\n']
  const offsets = [0]
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = Buffer.byteLength(parts.join(''), 'binary')
    parts.push(`${id} 0 obj\n${objects[id]}\nendobj\n`)
  }
  const xrefOffset = Buffer.byteLength(parts.join(''), 'binary')
  parts.push(`xref\n0 ${objects.length}\n0000000000 65535 f \n`)
  for (let id = 1; id < objects.length; id += 1) {
    parts.push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`)
  }
  parts.push(`trailer\n<< /Size ${objects.length} /Root 1 0 R${trailerExtra} >>\nstartxref\n${xrefOffset}\n%%EOF\n`)
  return parts.join('')
}

// 中文注释：是什么：pdfText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 pdfText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function pdfText(value) {
  return value.replace(/[\\()]/g, /* 中文注释：是什么：replace 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 replace 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。*/ (match) => `\\${match}`)
}

// 中文注释：是什么：writeManifest 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 writeManifest 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function writeManifest(filePath, content) {
  fs.writeFileSync(filePath, JSON.stringify({
    generatedAt: new Date().toISOString(),
    ...content,
  }, null, 2), 'utf8')
}
