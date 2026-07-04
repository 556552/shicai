import { readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative } from 'node:path'

const ROOT = process.cwd()
const SRC_ROOT = join(ROOT, 'src')
const STYLE_ROOT = join(SRC_ROOT, 'styles')
const SCANNED_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx'])
const CSS_EXTENSIONS = new Set(['.css'])
const LEGACY_CLASS_TOKENS = new Set([
  'panel',
  'button',
  'text-button',
  'icon-button',
  'toggle',
  'switch',
  'inline-input',
  'empty-state',
])
const REQUIRED_PRIMITIVES = [
  'NativeButton',
  'NativeIconButton',
  'NativeTextField',
  'NativeSelectField',
  'NativeDialog',
  'NativeSheet',
  'NativeList',
  'NativeTable',
  'NativeInspectorSection',
]
const ALLOWED_NON_APPLE_CSS = new Set([
  'src/App.css',
  'src/index.css',
])
const ALLOWED_CSS_IMPORTS = new Map([
  ['src/main.tsx', new Set(["./index.css"])],
  ['src/App.tsx', new Set(["./styles/apple-system.css"])],
])
const VISUAL_ALGORITHM_FILES = new Set([
  'src/modules/visualIdentity.ts',
  'src/modules/backgroundColorPipeline.ts',
  'src/modules/AmbientShaderBackdrop.tsx',
  'src/modules/FullscreenDynamicBackground.tsx',
])

const violations = []

// 中文注释：是什么：listFiles 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 listFiles 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function listFiles(dir) {
  // 中文注释：是什么：flatMap 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 flatMap 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    const stat = statSync(path)
    if (stat.isDirectory()) return listFiles(path)
    return [path]
  })
}

// 中文注释：是什么：lineNumberAt 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 lineNumberAt 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function lineNumberAt(source, index) {
  let line = 1
  for (let offset = 0; offset < index; offset += 1) {
    if (source.charCodeAt(offset) === 10) line += 1
  }
  return line
}

// 中文注释：是什么：addViolation 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 addViolation 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function addViolation(kind, file, line, detail) {
  violations.push({ kind, file, line, detail })
}

// 中文注释：是什么：relativePath 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 relativePath 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function relativePath(file) {
  return relative(ROOT, file).replaceAll('\\', '/')
}

// 中文注释：是什么：isPrimitiveFile 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isPrimitiveFile 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isPrimitiveFile(file) {
  return relative(SRC_ROOT, file).split('/')[0] === 'ui'
}

// 中文注释：是什么：extractStringLiterals 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 extractStringLiterals 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function extractStringLiterals(source) {
  const literals = []
  const pattern = /(['"`])((?:\\.|(?!\1)[\s\S])*)\1/g
  let match
  while ((match = pattern.exec(source))) {
    literals.push({ index: match.index, value: match[2] })
  }
  return literals
}

// 中文注释：是什么：scanLegacyClassTokens 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 scanLegacyClassTokens 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function scanLegacyClassTokens(file, source) {
  const classNamePattern = /className\s*=\s*(?:"([^"]*)"|'([^']*)'|{([^}]+)})/gs
  let classNameMatch

  while ((classNameMatch = classNamePattern.exec(source))) {
    const directValue = classNameMatch[1] ?? classNameMatch[2]
    const candidates = directValue !== undefined
      ? [{ index: classNameMatch.index, value: directValue }]
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      : extractStringLiterals(classNameMatch[3] ?? '').map((literal) => ({
          index: classNameMatch.index + literal.index,
          value: literal.value,
        }))

    for (const literal of candidates) {
      const tokens = literal.value.split(/\s+/).filter(Boolean)
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const forbidden = tokens.filter((token) => LEGACY_CLASS_TOKENS.has(token))
      if (forbidden.length) {
        addViolation('legacy-class', file, lineNumberAt(source, literal.index), `uses ${forbidden.join(', ')}`)
      }
    }
  }
}

// 中文注释：是什么：scanRawControls 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 scanRawControls 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function scanRawControls(file, source) {
  if (isPrimitiveFile(join(ROOT, file))) return
  const pattern = /<\/?(button|input|select|textarea)\b/g
  let match
  while ((match = pattern.exec(source))) {
    addViolation('raw-control', file, lineNumberAt(source, match.index), `uses ${match[0]}`)
  }
}

// 中文注释：是什么：scanBusinessVisualHardcoding 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 scanBusinessVisualHardcoding 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function scanBusinessVisualHardcoding(file, source) {
  if (isPrimitiveFile(join(ROOT, file)) || VISUAL_ALGORITHM_FILES.has(file)) return
  const rules = [
    ['hardcoded-color', /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g],
    ['hardcoded-radius', /\bborderRadius\s*:\s*(?:['"]?\d|`?\d)/g],
    ['hardcoded-control-size', /\b(?:height|minHeight)\s*:\s*['"]?(?:3[0-9]|4[0-9]|5[0-9])px?\b/g],
    ['hardcoded-shadow', /\bboxShadow\s*:\s*['"`]/g],
  ]

  for (const [kind, pattern] of rules) {
    let match
    while ((match = pattern.exec(source))) {
      addViolation(kind, file, lineNumberAt(source, match.index), match[0])
    }
  }
}

// 中文注释：是什么：scanCssFileGovernance 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 scanCssFileGovernance 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function scanCssFileGovernance(file, source) {
  if (!file.startsWith('src/styles/') && CSS_EXTENSIONS.has(extname(file)) && !ALLOWED_NON_APPLE_CSS.has(file)) {
    addViolation('css-location', file, 1, 'new UI CSS must live in src/styles/apple-*.css')
  }
  if (file.startsWith('src/styles/') && !/^src\/styles\/apple-[a-z0-9-]+\.css$/.test(file)) {
    addViolation('css-location', file, 1, 'style system files must be named apple-*.css')
  }
  if (file !== 'src/styles/apple-tokens.css') {
    const localTokenPattern = /--apple-[\w-]+\s*:/g
    let match
    while ((match = localTokenPattern.exec(source))) {
      addViolation('token-source', file, lineNumberAt(source, match.index), 'apple tokens may only be defined in apple-tokens.css')
    }
  }
}

// 中文注释：是什么：scanCssImports 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 scanCssImports 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function scanCssImports(file, source) {
  const pattern = /import\s+['"]([^'"]+\.css)['"]/g
  let match
  while ((match = pattern.exec(source))) {
    const importPath = match[1]
    const allowedForFile = ALLOWED_CSS_IMPORTS.get(file)
    if (!allowedForFile?.has(importPath)) {
      addViolation('css-import', file, lineNumberAt(source, match.index), `unexpected CSS import ${importPath}`)
    }
  }
}

// 中文注释：是什么：scanAppleSystemImports 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 scanAppleSystemImports 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function scanAppleSystemImports() {
  const source = readFileSync(join(ROOT, 'src/styles/apple-system.css'), 'utf8')
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const imports = [...source.matchAll(/@import\s+['"]([^'"]+)['"]/g)].map((match) => match[1])
  for (const importPath of imports) {
    if (!/^\.\/apple-[a-z0-9-]+\.css$/.test(importPath)) {
      addViolation('css-import', 'src/styles/apple-system.css', 1, `apple-system may only import apple-*.css, found ${importPath}`)
    }
  }
  if (!imports.includes('./apple-tokens.css')) {
    addViolation('css-import', 'src/styles/apple-system.css', 1, 'apple-tokens.css must be the first design-system import')
  }
  if (imports[0] !== './apple-tokens.css') {
    addViolation('css-import', 'src/styles/apple-system.css', 1, 'apple-tokens.css must be imported first')
  }
}

// 中文注释：是什么：scanPrimitiveInventory 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 scanPrimitiveInventory 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function scanPrimitiveInventory() {
  for (const name of REQUIRED_PRIMITIVES) {
    const file = join(ROOT, `src/ui/${name}.tsx`)
    try {
      statSync(file)
    } catch {
      addViolation('primitive-missing', `src/ui/${name}.tsx`, 1, `${name} is required by governance`)
    }
  }
}

for (const absolute of listFiles(SRC_ROOT)) {
  const file = relativePath(absolute)
  const extension = extname(file)
  const source = readFileSync(absolute, 'utf8')

  if (SCANNED_EXTENSIONS.has(extension)) {
    scanLegacyClassTokens(file, source)
    scanRawControls(file, source)
    scanBusinessVisualHardcoding(file, source)
    scanCssImports(file, source)
  }

  if (CSS_EXTENSIONS.has(extension)) {
    scanCssFileGovernance(file, source)
  }
}

scanAppleSystemImports()
scanPrimitiveInventory()

if (violations.length) {
  console.error('Native UI contract failed.')
  for (const violation of violations) {
    console.error(`- [${violation.kind}] ${violation.file}:${violation.line} ${violation.detail}`)
  }
  process.exit(1)
}

console.log('Native UI contract passed.')
