import { readFile, readdir } from 'node:fs/promises'

const serverSource = await readFile(new URL('../server/lan-server.mjs', import.meta.url), 'utf8')
const mediaAssetsSource = await readFile(new URL('../server/media/assets.mjs', import.meta.url), 'utf8')
const serverRuntimeFiles = [
  'server/runtime/core.mjs',
  'server/runtime/config.mjs',
  'server/runtime/access.mjs',
  'server/runtime/schema.mjs',
  'server/runtime/app-data.mjs',
  'server/runtime/material-helpers.mjs',
  'server/runtime/history-helpers.mjs',
  'server/runtime/tags.mjs',
  'server/runtime/memory-helpers.mjs',
  'server/runtime/import-staging.mjs',
  'server/runtime/import-queue.mjs',
  'server/runtime/ops.mjs',
  'server/runtime/backup-zip.mjs',
  'server/runtime/operation-journal.mjs',
  'server/runtime/open-capabilities.mjs',
  'server/runtime/http.mjs',
]
const serverRuntimeSources = await Promise.all(serverRuntimeFiles.map(async (file) => ({
  file,
  source: await readFile(new URL(`../${file}`, import.meta.url), 'utf8'),
})))
const browserRuntimeSource = [
  serverSource,
  mediaAssetsSource,
  ...serverRuntimeSources.map(({ source }) => source),
].join('\n')
const serverDomainFiles = [
  'server/domain/access.mjs',
  'server/domain/imports.mjs',
  'server/domain/materials.mjs',
  'server/domain/quotes.mjs',
  'server/domain/backgrounds.mjs',
  'server/domain/history.mjs',
  'server/domain/random.mjs',
  'server/domain/tags.mjs',
  'server/domain/memory.mjs',
  'server/domain/backup.mjs',
  'server/domain/analytics.mjs',
]
const serverDomainLayerFiles = serverDomainFiles.flatMap((file) => [
  file.replace(/\.mjs$/, '.service.mjs'),
  file.replace(/\.mjs$/, '.repository.mjs'),
])
const serverDomainSources = await Promise.all(serverDomainFiles.map(async (file) => ({
  file,
  source: await readFile(new URL(`../${file}`, import.meta.url), 'utf8'),
})))
const serverDomainLayerSources = await Promise.all(serverDomainLayerFiles.map(async (file) => ({
  file,
  source: await readFile(new URL(`../${file}`, import.meta.url), 'utf8'),
})))
const tauriSource = await readFile(new URL('../src-tauri/src/lib.rs', import.meta.url), 'utf8')
const tauriBootstrapSource = await readFile(new URL('../src-tauri/src/bootstrap.rs', import.meta.url), 'utf8')
const tauriCommandModuleSources = await Promise.all([
  '../src-tauri/src/app_commands.rs',
  '../src-tauri/src/material_commands.rs',
  '../src-tauri/src/quote_commands.rs',
  '../src-tauri/src/history_commands.rs',
  '../src-tauri/src/memory_commands.rs',
  '../src-tauri/src/import_commands.rs',
  '../src-tauri/src/global_search.rs',
  '../src-tauri/src/tag_commands.rs',
  '../src-tauri/src/config_templates.rs',
  '../src-tauri/src/file_commands.rs',
  '../src-tauri/src/backup_commands.rs',
  '../src-tauri/src/system_commands.rs',
  '../src-tauri/src/random_commands.rs',
  '../src-tauri/src/background_commands.rs',
  '../src-tauri/src/analytics_commands.rs',
].map((file) => readFile(new URL(file, import.meta.url), 'utf8')))
const tauriCommandDefinitionSource = [tauriSource, ...tauriCommandModuleSources].join('\n')
const tauriConfigSource = await readFile(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8')
const backendSource = await readFile(new URL('../src/backend.ts', import.meta.url), 'utf8')
const backendHooksSource = await readFile(new URL('../src/modules/backendHooks.ts', import.meta.url), 'utf8')
const commandMetadataSource = await readFile(new URL('../shared/commandMetadata.mjs', import.meta.url), 'utf8')
const frontendSources = await readSourceFiles(new URL('../src/', import.meta.url))
const packageSource = await readFile(new URL('../package.json', import.meta.url), 'utf8')
const workflowSource = await readFile(new URL('../.github/workflows/structure-governance.yml', import.meta.url), 'utf8')
const pullRequestTemplate = await readFile(new URL('../.github/pull_request_template.md', import.meta.url), 'utf8')
const validateOpsSource = await readFile(new URL('../scripts/validate-ops.sh', import.meta.url), 'utf8')
const displaySource = await readFile(new URL('../src/displayEngine.ts', import.meta.url), 'utf8')
const appSupportSource = await readFile(new URL('../src/modules/appSupport.ts', import.meta.url), 'utf8')
const frontendRandomSource = await readFile(new URL('../src/randomEngine.ts', import.meta.url), 'utf8')
const serverRandomSource = await readFile(new URL('../server/random-engine.mjs', import.meta.url), 'utf8')
const operationsDoc = await readFile(new URL('../docs/operations.md', import.meta.url), 'utf8')
const packageJson = JSON.parse(packageSource)
const tauriConfig = JSON.parse(tauriConfigSource)

// 中文注释：是什么：readSourceFiles 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 readSourceFiles 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function readSourceFiles(dirUrl, prefix = 'src') {
  const entries = await readdir(dirUrl, { withFileTypes: true })
  const sources = []
  for (const entry of entries) {
    const childPath = `${prefix}/${entry.name}`
    const childUrl = new URL(`${entry.name}${entry.isDirectory() ? '/' : ''}`, dirUrl)
    if (entry.isDirectory()) {
      sources.push(...await readSourceFiles(childUrl, childPath))
    } else if (/\.[jt]sx?$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      sources.push({ file: childPath, source: await readFile(childUrl, 'utf8') })
    }
  }
  return sources
}

// 中文注释：是什么：duplicateValues 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 duplicateValues 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function duplicateValues(values) {
  const seen = new Set()
  const duplicates = new Set()
  for (const value of values) {
    if (seen.has(value)) duplicates.add(value)
    seen.add(value)
  }
  return [...duplicates].sort()
}

// 中文注释：是什么：assertNoDuplicates 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 assertNoDuplicates 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function assertNoDuplicates(label, values) {
  const duplicates = duplicateValues(values)
  if (!duplicates.length) return
  console.error(`${label} 重复：${duplicates.join(', ')}`)
  process.exit(1)
}

// 中文注释：是什么：assertAllKnown 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 assertAllKnown 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function assertAllKnown(label, values, known, knownLabel) {
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const unknown = [...values].filter((name) => !known.has(name)).sort()
  if (!unknown.length) return
  console.error(`${label} 未在 ${knownLabel} 注册：${unknown.join(', ')}`)
  process.exit(1)
}

// 中文注释：是什么：assertSameList 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 assertSameList 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function assertSameList(label, left, right) {
  if (left.join('\n') === right.join('\n')) return
  console.error(`${label} 不一致：left=${left.join(', ')}, right=${right.join(', ')}`)
  process.exit(1)
}

// 中文注释：是什么：assertIncludes 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 assertIncludes 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function assertIncludes(source, needle, label) {
  if (source.includes(needle)) return
  console.error(`${label} 缺少：${needle}`)
  process.exit(1)
}

// 中文注释：是什么：assertScriptIncludes 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 assertScriptIncludes 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function assertScriptIncludes(name, needle) {
  const script = packageJson.scripts?.[name]
  if (typeof script === 'string' && script.includes(needle)) return
  console.error(`package.json scripts.${name} 必须包含：${needle}`)
  process.exit(1)
}

assertScriptIncludes('check:backend-parity', 'scripts/check-backend-parity.mjs')
assertScriptIncludes('build', 'npm run check:backend-parity')
assertIncludes(validateOpsSource, 'npm run check:backend-parity', 'scripts/validate-ops.sh')
assertIncludes(workflowSource, 'npm run check:backend-parity', '.github/workflows/structure-governance.yml')
for (const path of [
  'scripts/check-backend-parity.mjs',
  'server/lan-server.mjs',
  'server/db/**',
  'server/runtime/core.mjs',
  'server/runtime/config.mjs',
  'server/runtime/access.mjs',
  'server/runtime/schema.mjs',
  'server/runtime/app-data.mjs',
  'server/runtime/material-helpers.mjs',
  'server/runtime/history-helpers.mjs',
  'server/runtime/tags.mjs',
  'server/runtime/memory-helpers.mjs',
  'server/runtime/import-staging.mjs',
  'server/runtime/import-queue.mjs',
  'server/runtime/ops.mjs',
  'server/runtime/backup-zip.mjs',
  'server/runtime/http.mjs',
  'server/media/**',
  'server/media/assets.mjs',
  'server/media/backgrounds.mjs',
  'server/media/cache.mjs',
  'server/random-engine.mjs',
  'server/utils/**',
  'src/backend.ts',
  'src/modules/backendHooks.ts',
  'src/randomEngine.ts',
  'src/displayEngine.ts',
  'src-tauri/src/lib.rs',
  'src-tauri/src/bootstrap.rs',
  'src-tauri/src/app_commands.rs',
  'src-tauri/src/material_commands.rs',
  'src-tauri/src/quote_commands.rs',
  'src-tauri/src/history_commands.rs',
  'src-tauri/src/memory_commands.rs',
  'src-tauri/src/import_commands.rs',
  'src-tauri/src/global_search.rs',
  'src-tauri/src/tag_commands.rs',
  'src-tauri/src/config_templates.rs',
  'src-tauri/src/file_commands.rs',
  'src-tauri/src/backup_commands.rs',
  'src-tauri/src/system_commands.rs',
  'src-tauri/src/random_commands.rs',
  'src-tauri/src/background_commands.rs',
  'src-tauri/src/analytics_commands.rs',
  'src-tauri/tauri.conf.json',
  'Dockerfile',
  'docker-compose.yml',
  'Caddyfile',
  'scripts/validate-ops.sh',
  'docs/operations.md',
]) {
  assertIncludes(workflowSource, path, '.github/workflows/structure-governance.yml paths')
}
for (const path of serverDomainFiles) {
  assertIncludes(workflowSource, path, '.github/workflows/structure-governance.yml paths')
}
assertIncludes(workflowSource, 'server/domain/**', '.github/workflows/structure-governance.yml paths')
assertIncludes(workflowSource, 'server/runtime/**', '.github/workflows/structure-governance.yml paths')
assertIncludes(workflowSource, 'server/db/**', '.github/workflows/structure-governance.yml paths')
assertIncludes(workflowSource, 'server/media/**', '.github/workflows/structure-governance.yml paths')
assertIncludes(workflowSource, 'server/utils/**', '.github/workflows/structure-governance.yml paths')
assertIncludes(workflowSource, 'npm run validate:ops', '.github/workflows/structure-governance.yml')
assertIncludes(pullRequestTemplate, 'npm run check:backend-parity', '.github/pull_request_template.md')
for (const contractTopic of [
  'domain commands',
  'server/runtime/schema.mjs',
  'src/modules/backendHooks.ts',
  'assetProtocol.scope',
  'tauri-asset:',
  'npm run build',
  'Structure Governance workflow',
]) {
  assertIncludes(operationsDoc, contractTopic, 'docs/operations.md 后端一致性检查说明')
}

if (/^const [a-zA-Z]+Commands = \{/m.test(serverSource)) {
  throw new Error('浏览器服务 commands 必须放在 server/domain/*.mjs 中')
}
const commandDomainFactories = new Map([
  ['server/domain/access.mjs', 'createAccessCommands'],
  ['server/domain/imports.mjs', 'createImportsCommands'],
  ['server/domain/materials.mjs', 'createMaterialsCommands'],
  ['server/domain/quotes.mjs', 'createQuotesCommands'],
  ['server/domain/backgrounds.mjs', 'createBackgroundsCommands'],
  ['server/domain/history.mjs', 'createHistoryCommands'],
  ['server/domain/random.mjs', 'createRandomCommands'],
  ['server/domain/tags.mjs', 'createTagsCommands'],
  ['server/domain/memory.mjs', 'createMemoryCommands'],
  ['server/domain/backup.mjs', 'createBackupCommands'],
  ['server/domain/analytics.mjs', 'createAnalyticsCommands'],
])
const serverCommandNames = []
const serverCommandDomainNames = []
const serverDomainLayerSourceByFile = new Map(serverDomainLayerSources.map(({ file, source }) => [file, source]))
for (const { file, source } of serverDomainSources) {
  const factoryName = commandDomainFactories.get(file)
  if (!factoryName) throw new Error(`未配置浏览器服务 command domain：${file}`)
  const domainBase = file.slice('server/domain/'.length).replace(/\.mjs$/, '')
  const factorySuffix = factoryName.match(/^create([A-Za-z]+)Commands$/)?.[1]
  if (!factorySuffix) throw new Error(`无法识别浏览器服务 command factory：${factoryName}`)
  const serviceFile = `server/domain/${domainBase}.service.mjs`
  const repositoryFile = `server/domain/${domainBase}.repository.mjs`
  const serviceFactory = `create${factorySuffix}Service`
  const repositoryFactory = `create${factorySuffix}Repository`
  const serviceSource = serverDomainLayerSourceByFile.get(serviceFile)
  const repositorySource = serverDomainLayerSourceByFile.get(repositoryFile)
  if (!serviceSource) throw new Error(`缺少浏览器服务 domain service：${serviceFile}`)
  if (!repositorySource) throw new Error(`缺少浏览器服务 domain repository：${repositoryFile}`)
  serverCommandDomainNames.push(factoryName)
  assertIncludes(source, `export function ${factoryName}(ctx)`, `${file} command factory`)
  assertIncludes(serverSource, `import { ${factoryName} } from './domain/${file.slice('server/domain/'.length)}'`, 'server/lan-server.mjs command factory import')
  assertIncludes(source, `import { ${serviceFactory} } from './${domainBase}.service.mjs'`, `${file} service import`)
  assertIncludes(source, `const service = ${serviceFactory}(ctx)`, `${file} service wiring`)
  assertIncludes(serviceSource, `import { ${repositoryFactory} } from './${domainBase}.repository.mjs'`, `${serviceFile} repository import`)
  assertIncludes(serviceSource, `const repository = ${repositoryFactory}(ctx)`, `${serviceFile} repository wiring`)
  assertIncludes(repositorySource, `export function ${repositoryFactory}(ctx)`, `${repositoryFile} repository factory`)
  if (/\bwithConfiguredConn\b|\bconn\.(?:execute|query|beginTransaction|commit|rollback)\b/.test(source)) {
    console.error(`command 文件不能包含数据库或事务调用：${file}`)
    process.exit(1)
  }
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const domainCommands = [...source.matchAll(/\n    async\s+([a-z_]+)\s*\(/g)].map((entry) => entry[1])
  if (!domainCommands.length) throw new Error(`浏览器服务 command domain 为空：${file}`)
  const serviceCommands = [...serviceSource.matchAll(/\n    async\s+([a-z_]+)\s*\(/g)].map((entry) => entry[1])
  const repositoryCommands = [...repositorySource.matchAll(/\n    async\s+([a-z_]+)\s*\(/g)].map((entry) => entry[1])
  assertSameList(`${file} commands/service`, domainCommands.sort(), serviceCommands.sort())
  assertSameList(`${file} service/repository`, serviceCommands.sort(), repositoryCommands.sort())
  serverCommandNames.push(...domainCommands)
}
assertNoDuplicates('浏览器服务 commands', serverCommandNames)
const serverCommands = new Set(serverCommandNames)

const registeredDomainBlock = serverSource.match(/const commands = mergeCommandDomains\(\{([\s\S]*?)\n\}\)/)?.[1]
if (!registeredDomainBlock) throw new Error('无法定位浏览器服务 command domain 注册表')
const registeredCommandDomainNames = [...registeredDomainBlock.matchAll(/:\s*(create[A-Za-z]+Commands)\(commandContext\)/g)]
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  .map((match) => match[1])
assertSameList(
  '浏览器服务 command domain 注册',
  serverCommandDomainNames.sort(),
  registeredCommandDomainNames.sort(),
)

const handlerMatch = tauriBootstrapSource.match(/tauri::generate_handler!\[([\s\S]*?)\]/)
if (!handlerMatch) {
  throw new Error('无法定位 Tauri generate_handler 列表')
}

const tauriCommandNames = [...handlerMatch[1].matchAll(/(?:crate::(?:[a-z0-9_]+::)*)?([a-z0-9_]+)\s*,?/g)]
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  .map((match) => match[1])
  .filter((name) => name !== 'crate')
assertNoDuplicates('Tauri generate_handler', tauriCommandNames)
const tauriCommands = new Set(tauriCommandNames)

const tauriCommandDefinitions = new Set(
  [...tauriCommandDefinitionSource.matchAll(/#\[tauri::command\]\s*(?:#\[[^\n]+\]\s*)*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([a-z_]+)/g)]
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((match) => match[1]),
)
assertSameList(
  'Tauri command 定义与 handler',
  [...tauriCommandDefinitions].sort(),
  [...tauriCommands].sort(),
)

// 中文注释：是什么：backendCallCommands 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 backendCallCommands 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function backendCallCommands(source, label) {
  const callPattern = /\bcallBackend(?:<[\s\S]*?>)?\s*\(/g
  const commandPattern = /\bcallBackend(?:<[\s\S]*?>)?\s*\(\s*(['"])([a-z_]+)\1/g
  const callCount = [...source.matchAll(callPattern)].length
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const commands = [...source.matchAll(commandPattern)].map((match) => match[2])
  if (callCount !== commands.length) {
    console.error(`${label} 的 callBackend 必须使用静态字符串命令名`)
    process.exit(1)
  }
  assertNoDuplicates(`${label} callBackend 命令`, commands)
  return new Set(commands)
}

const frontendBackendCommands = backendCallCommands(backendHooksSource, 'src/modules/backendHooks.ts')
// 前端后端调用集中在业务 hooks，避免 Browser/Tauri 某端漏注册。
const directBackendImportPattern = /import\s+\{[^}]*\bcallBackend\b[^}]*\}\s+from\s+['"](?:\.\.?\/)+backend['"]/
if (!directBackendImportPattern.test(backendHooksSource)) {
  console.error('src/modules/backendHooks.ts 必须是前端唯一的 callBackend 编排入口')
  process.exit(1)
}
const unexpectedBackendImports = frontendSources
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  .filter(({ file }) => file !== 'src/modules/backendHooks.ts')
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  .filter(({ source }) => directBackendImportPattern.test(source))
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  .map(({ file }) => file)
if (unexpectedBackendImports.length) {
  console.error(`callBackend 只能在 src/modules/backendHooks.ts 编排：${unexpectedBackendImports.join(', ')}`)
  process.exit(1)
}
const unexpectedBackendCalls = frontendSources
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  .filter(({ file }) => !['src/backend.ts', 'src/modules/backendHooks.ts'].includes(file))
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  .filter(({ source }) => /\bcallBackend(?:<[\s\S]*?>)?\s*\(/.test(source))
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  .map(({ file }) => file)
if (unexpectedBackendCalls.length) {
  console.error(`callBackend 调用只能出现在 src/modules/backendHooks.ts：${unexpectedBackendCalls.join(', ')}`)
  process.exit(1)
}

const browserFixedEndpoints = [...backendSource.matchAll(/fetch\(`\$\{API_BASE\}\/api\/([a-z_]+)`/g)]
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  .map((match) => match[1])
assertNoDuplicates('浏览器固定 API endpoint', browserFixedEndpoints)
for (const endpoint of browserFixedEndpoints) {
  if (!serverSource.includes(`url.pathname === '/api/${endpoint}'`)) {
    console.error(`浏览器固定 API endpoint 未在服务端注册：${endpoint}`)
    process.exit(1)
  }
}

const expectedTauriAssetScopes = [
  '$APPCONFIG/uploads/materials/**',
  '$APPCONFIG/uploads/backgrounds/**',
]
// Tauri 返回 tauri-asset: 本地资源时，scope、CSP 与前端转换必须同步维护。
const assetProtocol = tauriConfig.app?.security?.assetProtocol
if (!assetProtocol?.enable) {
  console.error('Tauri assetProtocol 必须启用')
  process.exit(1)
}
const tauriAssetScopes = new Set(Array.isArray(assetProtocol.scope) ? assetProtocol.scope : [])
for (const scope of expectedTauriAssetScopes) {
  if (!tauriAssetScopes.has(scope)) {
    console.error(`Tauri assetProtocol scope 缺少：${scope}`)
    process.exit(1)
  }
}
const tauriCsp = `${tauriConfig.app?.security?.csp ?? ''}`
if (!/\bimg-src\b[^;]*\basset:/.test(tauriCsp) || !/\bimg-src\b[^;]*http:\/\/asset\.localhost/.test(tauriCsp)) {
  console.error('Tauri CSP img-src 必须允许 asset: 和 http://asset.localhost')
  process.exit(1)
}
if (!backendSource.includes("const TAURI_ASSET_PREFIX = 'tauri-asset:'")) {
  console.error('前端资源转换必须识别 tauri-asset: 前缀')
  process.exit(1)
}
if (!backendSource.includes('convertFileSrc(filePath)')) {
  console.error('前端 tauri-asset: 资源必须通过 convertFileSrc 转换')
  process.exit(1)
}
if (!tauriSource.includes('format!("tauri-asset:{}"') || !tauriSource.includes('uploads/materials/') || !tauriSource.includes('uploads/backgrounds/')) {
  console.error('Tauri 资源 URL 与上传目录契约不完整')
  process.exit(1)
}
const browserMediaSource = browserRuntimeSource
if (!browserMediaSource.includes('/api/media/${scope}/') || !browserMediaSource.includes('(material|history|background)')) {
  console.error('浏览器服务媒体路由必须覆盖 material/history/background')
  process.exit(1)
}

const knownRuntimeCommands = new Set([...serverCommands, ...tauriCommands])
assertAllKnown('前端 callBackend 命令', frontendBackendCommands, knownRuntimeCommands, 'Browser/Tauri 后端')

// 中文注释：是什么：assertRuntimeOnly 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 assertRuntimeOnly 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function assertRuntimeOnly(label, names, presentSet, absentSet, presentLabel, absentLabel) {
  for (const name of names) {
    if (!presentSet.has(name)) {
      console.error(`${label} 命令未在 ${presentLabel} 注册：${name}`)
      process.exit(1)
    }
    if (absentSet.has(name)) {
      console.error(`${label} 命令不应同时出现在 ${absentLabel}：${name}`)
      process.exit(1)
    }
  }
}

const browserOnly = new Set([
  'access_status',
  'verify_access',
  'load_access_audit',
  'revoke_access_sessions',
  'save_access_mode',
  'issue_api_token',
  'load_open_capabilities',
  'save_open_capabilities',
  'test_open_webhook',
  'load_data_diagnostics',
  'load_operation_journal',
  'load_recycle_bin',
  'export_diagnostic_bundle',
  'restore_recycle_entry',
  'run_media_consistency_check',
  'undo_operation',
  'bookmark_save',
])
const tauriOnly = new Set(['import_text_file', 'export_text_file'])

assertRuntimeOnly('Browser-only', browserOnly, serverCommands, tauriCommands, '浏览器服务', 'Tauri')
assertRuntimeOnly('Tauri-only', tauriOnly, tauriCommands, serverCommands, 'Tauri', '浏览器服务')

for (const name of frontendBackendCommands) {
  if (browserOnly.has(name) || tauriOnly.has(name)) continue
  if (!serverCommands.has(name) || !tauriCommands.has(name)) {
    console.error(`前端共用命令必须同时存在于 Browser 与 Tauri：${name}`)
    process.exit(1)
  }
}

const retryableBlock = commandMetadataSource.match(/RETRYABLE_COMMAND_NAMES\s*=\s*\[([\s\S]*?)\]/)?.[1]
if (!retryableBlock) {
  throw new Error('无法读取 RETRYABLE_COMMAND_NAMES')
}
const retryableCommands = new Set(
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  [...retryableBlock.matchAll(/['"]([a-z_]+)['"]/g)].map((match) => match[1]),
)
assertAllKnown('RETRYABLE_COMMAND_NAMES', retryableCommands, serverCommands, '浏览器服务 commands')

const missingInTauri = [...serverCommands]
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  .filter((name) => !browserOnly.has(name) && !tauriCommands.has(name))
  .sort()
const missingInServer = [...tauriCommands]
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  .filter((name) => !tauriOnly.has(name) && !serverCommands.has(name))
  .sort()

if (missingInTauri.length || missingInServer.length) {
  if (missingInTauri.length) {
    console.error(`Tauri 缺少命令：${missingInTauri.join(', ')}`)
  }
  if (missingInServer.length) {
    console.error(`浏览器服务缺少命令：${missingInServer.join(', ')}`)
  }
  process.exit(1)
}

const checkedConstants = [
  ['MAX_GENERATION_COUNT', /const MAX_GENERATION_COUNT = (\d+)/, /const MAX_GENERATION_COUNT: u64 = ([\d_]+);/],
  ['MAX_RANDOM_WEIGHT', /const MAX_RANDOM_WEIGHT = ([\d_]+)/, /const MAX_RANDOM_WEIGHT: f64 = ([\d_]+)\.0;/],
  ['MAX_COMPLEX_MATERIAL_ITEMS', /const MAX_COMPLEX_MATERIAL_ITEMS = (\d+)/, /const MAX_COMPLEX_MATERIAL_ITEMS: usize = ([\d_]+);/],
  ['MAX_IMAGES_PER_MATERIAL', /const MAX_IMAGES_PER_MATERIAL = (\d+)/, /const MAX_IMAGES_PER_MATERIAL: usize = ([\d_]+);/],
  ['MAX_IMAGE_BYTES', /const MAX_IMAGE_BYTES = ([\d *]+)/, /const MAX_IMAGE_BYTES: usize = ([\d_ *]+);/],
  ['DEFAULT_BACKUP_ASSET_BYTES', /const DEFAULT_BACKUP_ASSET_BYTES = ([\d *]+)/, /const DEFAULT_BACKUP_ASSET_BYTES: u64 = ([\d_ *]+);/],
  ['DISPLAY_CONFIG_VERSION', /const DISPLAY_CONFIG_VERSION = (\d+)/, /const DISPLAY_CONFIG_VERSION: u64 = (\d+);/],
  ['MAX_MYSQL_UNSIGNED_INT', /const MAX_MYSQL_UNSIGNED_INT = ([\d_]+)/, /const MAX_MYSQL_UNSIGNED_INT: u64 = ([\d_]+);/],
  ['MEMORY_FORGETTING_FACTOR', /const MEMORY_FORGETTING_FACTOR = ([\d.]+)/, /const MEMORY_FORGETTING_FACTOR: f64 = ([\d_.]+);/],
  ['MAX_MEMORY_STABILITY_DAYS', /const MAX_MEMORY_STABILITY_DAYS = ([\d_]+)/, /const MAX_MEMORY_STABILITY_DAYS: f64 = ([\d_]+)\.0;/],
  ['MAX_MEMORY_INTERVAL_MINUTES', /const MAX_MEMORY_INTERVAL_MINUTES = ([\d *]+)/, /const MAX_MEMORY_INTERVAL_MINUTES: u64 = ([\d_ *]+);/],
]

// 中文注释：是什么：normalizedNumber 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizedNumber 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizedNumber(source, pattern, label) {
  const match = source.match(pattern)
  if (!match) throw new Error(`无法读取 ${label}`)
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  // 中文注释：是什么：reduce 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 reduce 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return Number(match[1].replaceAll('_', '').split('*').map((part) => part.trim()).filter(Boolean).reduce((value, part) => value * Number(part), 1))
}

for (const [name, serverPattern, tauriPattern] of checkedConstants) {
  const serverValue = normalizedNumber(browserMediaSource, serverPattern, `browser ${name}`)
  const tauriValue = normalizedNumber(tauriSource, tauriPattern, `tauri ${name}`)
  if (serverValue !== tauriValue) {
    console.error(`${name} 不一致：browser=${serverValue}, tauri=${tauriValue}`)
    process.exit(1)
  }
}

const lockedMaxImagesPerMaterial = 1000
const frontendMaxImagesPerMaterial = normalizedNumber(appSupportSource, /export const MAX_IMAGES_PER_MATERIAL = (\d+)/, 'frontend MAX_IMAGES_PER_MATERIAL')
const serverMaxImagesPerMaterial = normalizedNumber(browserMediaSource, /const MAX_IMAGES_PER_MATERIAL = (\d+)/, 'browser MAX_IMAGES_PER_MATERIAL')
const tauriMaxImagesPerMaterial = normalizedNumber(tauriSource, /const MAX_IMAGES_PER_MATERIAL: usize = ([\d_]+);/, 'tauri MAX_IMAGES_PER_MATERIAL')
if ([frontendMaxImagesPerMaterial, serverMaxImagesPerMaterial, tauriMaxImagesPerMaterial].some((value) => value !== lockedMaxImagesPerMaterial)) {
  console.error(`MAX_IMAGES_PER_MATERIAL 必须固定为 ${lockedMaxImagesPerMaterial}：frontend=${frontendMaxImagesPerMaterial}, browser=${serverMaxImagesPerMaterial}, tauri=${tauriMaxImagesPerMaterial}`)
  process.exit(1)
}

// 中文注释：是什么：quotedValue 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 quotedValue 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function quotedValue(source, pattern, label) {
  const match = source.match(pattern)
  if (!match) throw new Error(`无法读取 ${label}`)
  const quoted = match[1].match(/['"]([^'"]+)['"]/)
  if (!quoted) throw new Error(`无法读取 ${label}`)
  return quoted[1]
}

const serverBackupLimitEnv = quotedValue(
  browserRuntimeSource,
  /const MAX_BACKUP_ASSET_BYTES = readNumberEnv\((['"][^'"]+['"]), DEFAULT_BACKUP_ASSET_BYTES/,
  'browser backup asset limit env',
)
const tauriBackupLimitEnv = quotedValue(
  tauriSource,
  /const BACKUP_ASSET_LIMIT_ENV: &str = (["'][^"']+["']);/,
  'tauri backup asset limit env',
)
if (serverBackupLimitEnv !== tauriBackupLimitEnv) {
  console.error(`备份资产上限环境变量不一致：browser=${serverBackupLimitEnv}, tauri=${tauriBackupLimitEnv}`)
  process.exit(1)
}

// 中文注释：是什么：normalizedExpression 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizedExpression 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizedExpression(source, pattern, label) {
  const match = source.match(pattern)
  if (!match) throw new Error(`无法读取 ${label}`)
  return match[1].replaceAll('_', '').replace(/\s+/g, '')
}

const serverMaxMemoryCounter = normalizedExpression(browserRuntimeSource, /const MAX_MEMORY_COUNTER = ([^\n]+)/, 'browser MAX_MEMORY_COUNTER')
const tauriMaxMemoryCounter = normalizedExpression(tauriSource, /const MAX_MEMORY_COUNTER: u64 = ([^;]+);/, 'tauri MAX_MEMORY_COUNTER')
if (serverMaxMemoryCounter !== tauriMaxMemoryCounter) {
  console.error(`MAX_MEMORY_COUNTER 不一致：browser=${serverMaxMemoryCounter}, tauri=${tauriMaxMemoryCounter}`)
  process.exit(1)
}

const frontendEngineMaxRandomWeight = normalizedNumber(frontendRandomSource, /const MAX_RANDOM_WEIGHT = ([\d_]+)/, 'frontend random MAX_RANDOM_WEIGHT')
const frontendMaxRandomWeight = normalizedNumber(appSupportSource, /const MAX_RANDOM_WEIGHT = ([\d_]+)/, 'frontend MAX_RANDOM_WEIGHT')
const serverMaxRandomWeight = normalizedNumber(browserRuntimeSource, /const MAX_RANDOM_WEIGHT = ([\d_]+)/, 'browser MAX_RANDOM_WEIGHT')
const serverEngineMaxRandomWeight = normalizedNumber(serverRandomSource, /const MAX_RANDOM_WEIGHT = ([\d_]+)/, 'server random MAX_RANDOM_WEIGHT')
if (
  frontendEngineMaxRandomWeight !== serverMaxRandomWeight ||
  frontendMaxRandomWeight !== serverMaxRandomWeight ||
  serverEngineMaxRandomWeight !== serverMaxRandomWeight
) {
  console.error(`MAX_RANDOM_WEIGHT 前后端不一致：random=${frontendEngineMaxRandomWeight}, frontend=${frontendMaxRandomWeight}, backend=${serverMaxRandomWeight}, serverRandom=${serverEngineMaxRandomWeight}`)
  process.exit(1)
}

const displayConfigVersion = normalizedNumber(displaySource, /export const DISPLAY_CONFIG_VERSION = (\d+)/, 'frontend DISPLAY_CONFIG_VERSION')
const serverDisplayConfigVersion = normalizedNumber(browserRuntimeSource, /const DISPLAY_CONFIG_VERSION = (\d+)/, 'browser DISPLAY_CONFIG_VERSION')
if (displayConfigVersion !== serverDisplayConfigVersion) {
  console.error(`DISPLAY_CONFIG_VERSION 前后端不一致：frontend=${displayConfigVersion}, backend=${serverDisplayConfigVersion}`)
  process.exit(1)
}

// 中文注释：是什么：memoryAlgorithmVersion 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 memoryAlgorithmVersion 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
const memoryAlgorithmVersion = (source, label) => {
  const match = source.match(/MEMORY_ALGORITHM_VERSION(?:: &str)? = ['"]([^'"]+)['"]/)
  if (!match) throw new Error(`无法读取 ${label} MEMORY_ALGORITHM_VERSION`)
  return match[1]
}

if (memoryAlgorithmVersion(browserRuntimeSource, 'browser') !== memoryAlgorithmVersion(tauriSource, 'tauri')) {
  console.error('MEMORY_ALGORITHM_VERSION 不一致')
  process.exit(1)
}

// 中文注释：是什么：quotedValues 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 quotedValues 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function quotedValues(source, pattern, label) {
  const match = source.match(pattern)
  if (!match) throw new Error(`无法读取 ${label}`)
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return [...match[1].matchAll(/['"]([^'"]+)['"]/g)].map((entry) => entry[1]).sort()
}

const frontendRandomVersion = quotedValues(
  frontendRandomSource,
  /RANDOM_ENGINE_VERSION = (['"][^'"]+['"])/,
  'frontend RANDOM_ENGINE_VERSION',
)[0]
const serverRandomVersion = quotedValues(
  serverRandomSource,
  /RANDOM_ENGINE_VERSION = (['"][^'"]+['"])/,
  'server RANDOM_ENGINE_VERSION',
)[0]
if (frontendRandomVersion !== serverRandomVersion) {
  console.error(`RANDOM_ENGINE_VERSION 不一致：frontend=${frontendRandomVersion}, server=${serverRandomVersion}`)
  process.exit(1)
}

assertSameList(
  'RandomFairnessMode',
  quotedValues(frontendRandomSource, /export type RandomFairnessMode = ([^\n]+)/, 'frontend RandomFairnessMode'),
  quotedValues(serverRandomSource, /const mode = \[([^\]]+)\]\.includes\((?:safeFairness|fairness)\.mode\)/, 'server RandomFairnessMode'),
)
assertSameList(
  'RandomWeightMode',
  quotedValues(frontendRandomSource, /export type RandomWeightMode = ([^\n]+)/, 'frontend RandomWeightMode'),
  quotedValues(serverRandomSource, /weightMode: \[([^\]]+)\]\.includes\((?:safeRule|rule)\.weightMode\)/, 'server RandomWeightMode'),
)
assertSameList(
  'RandomExcludeScope',
  quotedValues(frontendRandomSource, /export type RandomExcludeScope = ([^\n]+)/, 'frontend RandomExcludeScope'),
  quotedValues(serverRandomSource, /excludeScope: \[([^\]]+)\]\.includes\((?:safeRule|rule)\.excludeScope\)/, 'server RandomExcludeScope'),
)

// 中文注释：是什么：objectKeys 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 objectKeys 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function objectKeys(source, pattern, label) {
  const match = source.match(pattern)
  if (!match) throw new Error(`无法读取 ${label}`)
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return [...match[1].matchAll(/^\s+([a-zA-Z][a-zA-Z0-9_]*)(?:\s*:|,)/gm)].map((entry) => entry[1]).sort()
}

assertSameList(
  'RandomSelectionDiagnostics 字段',
  objectKeys(frontendRandomSource, /const diagnostics: RandomSelectionDiagnostics = \{([\s\S]*?)\n\s+\}/, 'frontend diagnostics'),
  objectKeys(serverRandomSource, /const diagnostics = \{([\s\S]*?)\n\s+\}/, 'server diagnostics'),
)
assertSameList(
  'RandomSelectionMeta 字段',
  objectKeys(frontendRandomSource, /const meta: RandomSelectionMeta = \{([\s\S]*?)\n  \}/, 'frontend meta'),
  objectKeys(serverRandomSource, /const meta = \{([\s\S]*?)\n  \}/, 'server meta'),
)

const serverMigrations = [...browserRuntimeSource.matchAll(/version:\s*(\d+),\s*\n\s*name:\s*'([^']+)'/g)]
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  .map((match) => ({ version: Number(match[1]), name: match[2] }))
  // 中文注释：是什么：sort 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 sort 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  .sort((left, right) => left.version - right.version)
const tauriMigrations = [...tauriSource.matchAll(/const ([A-Z_]+)_SCHEMA_VERSION: u64 = (\d+);\s*\nconst \1_SCHEMA_NAME: &str = "([^"]+)";/g)]
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  .map((match) => ({ version: Number(match[2]), name: match[3] }))
  // 中文注释：是什么：sort 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 sort 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  .sort((left, right) => left.version - right.version)
assertSameList(
  '数据库迁移版本',
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  serverMigrations.map((migration) => `${migration.version}:${migration.name}`),
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  tauriMigrations.map((migration) => `${migration.version}:${migration.name}`),
)
for (const migration of serverMigrations) {
  const expected = `\`${migration.version} ${migration.name}\``
  if (!operationsDoc.includes(expected)) {
    console.error(`数据库迁移文档缺少：${migration.version} ${migration.name}`)
    process.exit(1)
  }
}

const serverHistoryBlock = browserRuntimeSource.slice(
  browserRuntimeSource.indexOf('async function loadHistory'),
  browserRuntimeSource.indexOf('\nasync function loadPresets', browserRuntimeSource.indexOf('async function loadHistory')),
)
if (/WHERE\s+h\.group_id\s*=/.test(serverHistoryBlock)) {
  console.error('浏览器服务历史列表不应只返回当前素材库')
  process.exit(1)
}
if (/LIMIT\s+50\b/.test(serverHistoryBlock)) {
  console.error('浏览器服务历史列表不应先截断再交给前端筛选')
  process.exit(1)
}

const serverHistoryDomainSource = serverDomainLayerSourceByFile.get('server/domain/history.repository.mjs') ?? ''
const serverClearHistoryStart = serverHistoryDomainSource.indexOf('async clear_history')
if (serverClearHistoryStart < 0) throw new Error('无法定位浏览器服务 clear_history command')
const serverClearHistoryBlock = serverHistoryDomainSource.slice(
  serverClearHistoryStart,
  serverHistoryDomainSource.indexOf('\n  }\n\n  return', serverClearHistoryStart),
)
if (!serverClearHistoryBlock.includes('historyWhereClause')) {
  console.error('浏览器服务清空历史必须复用历史筛选条件')
  process.exit(1)
}

const tauriClearHistoryStart = tauriCommandDefinitionSource.indexOf('fn clear_history')
if (tauriClearHistoryStart < 0) throw new Error('无法定位 Tauri clear_history command')
const tauriClearHistoryEnd = tauriCommandDefinitionSource.indexOf('\n\n#[tauri::command]', tauriClearHistoryStart + 1)
const tauriClearHistoryBlock = tauriCommandDefinitionSource.slice(
  tauriClearHistoryStart,
  tauriClearHistoryEnd < 0 ? undefined : tauriClearHistoryEnd,
)
if (!tauriClearHistoryBlock.includes('history_where_clause')) {
  console.error('Tauri 清空历史必须复用历史筛选条件')
  process.exit(1)
}

const serverSearchFulltextStart = browserRuntimeSource.indexOf('async function addSearchFulltextSchema')
if (serverSearchFulltextStart < 0) throw new Error('无法定位浏览器服务 search_fulltext 迁移')
const serverSearchFulltextBlock = browserRuntimeSource.slice(
  serverSearchFulltextStart,
  browserRuntimeSource.indexOf('\n}\n\nexport const SCHEMA_MIGRATIONS', serverSearchFulltextStart),
)
const tauriSearchFulltextStart = tauriSource.indexOf('fn add_search_fulltext_schema')
if (tauriSearchFulltextStart < 0) throw new Error('无法定位 Tauri search_fulltext 迁移')
const tauriSearchFulltextBlock = tauriSource.slice(
  tauriSearchFulltextStart,
  tauriSource.indexOf('\n\n// 中文注释：是什么：add_complex_request_schema', tauriSearchFulltextStart),
)
for (const column of ['source_label', 'result_name', 'result_set', 'result_payload']) {
  assertIncludes(serverSearchFulltextBlock, `ADD COLUMN ${column}`, `浏览器服务 search_fulltext 迁移 ${column}`)
  assertIncludes(tauriSearchFulltextBlock, `${column} `, `Tauri search_fulltext 迁移 ${column}`)
}

const serverBackgroundSchemaStart = browserRuntimeSource.indexOf('async function createBackgroundAssetSchema')
if (serverBackgroundSchemaStart < 0) throw new Error('无法定位浏览器服务 background asset 迁移')
const serverBackgroundSchemaBlock = browserRuntimeSource.slice(
  serverBackgroundSchemaStart,
  browserRuntimeSource.indexOf('\n}\n\n// 中文注释：是什么：addThumbnailCacheSchema', serverBackgroundSchemaStart),
)
const tauriBackgroundSchemaStart = tauriSource.indexOf('fn create_background_asset_schema')
if (tauriBackgroundSchemaStart < 0) throw new Error('无法定位 Tauri background asset 迁移')
const tauriBackgroundSchemaBlock = tauriSource.slice(
  tauriBackgroundSchemaStart,
  tauriSource.indexOf('\n\n// 中文注释：是什么：run_schema_migrations', tauriBackgroundSchemaStart),
)
for (const column of ['deleted_at', 'deleted_by']) {
  assertIncludes(serverBackgroundSchemaBlock, `ADD COLUMN ${column}`, `浏览器服务 background_assets 迁移 ${column}`)
  assertIncludes(tauriBackgroundSchemaBlock, `${column} `, `Tauri background_assets 迁移 ${column}`)
}

console.log(`后端契约一致：${serverCommands.size} browser commands, ${tauriCommands.size} tauri commands`)
