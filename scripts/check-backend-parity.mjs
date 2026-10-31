import { readFile, readdir } from 'node:fs/promises'
import { validateSchemaMigrationImplementations } from '../server/db/migrations.mjs'
import { SCHEMA_MIGRATIONS } from '../server/runtime/schema.mjs'

// Node 是唯一业务实现源；此门禁只校验 Node 业务契约与 Rust 原生能力边界。
validateSchemaMigrationImplementations(SCHEMA_MIGRATIONS)

const root = new URL('../', import.meta.url)
const read = (path) => readFile(new URL(path, root), 'utf8')
const [
  serverSource,
  backendSource,
  backendHooksSource,
  commandMetadataSource,
  cargoSource,
  bootstrapSource,
  configSource,
  operationsDoc,
  packageSource,
  workflowSource,
  validateOpsSource,
  frontendRandomSource,
  serverRandomSource,
  appSupportSource,
  displaySource,
  serverAppDataSource,
  tauriConfigSource,
  tauriCapabilitySource,
  serverOpsSource,
] = await Promise.all([
  read('server/lan-server.mjs'),
  read('src/backend.ts'),
  read('src/modules/backendHooks.ts'),
  read('shared/commandMetadata.mjs'),
  read('src-tauri/Cargo.toml'),
  read('src-tauri/src/bootstrap.rs'),
  read('server/runtime/config.mjs'),
  read('docs/operations.md'),
  read('package.json'),
  read('.github/workflows/structure-governance.yml'),
  read('scripts/validate-ops.sh'),
  read('src/randomEngine.ts'),
  read('server/random-engine.mjs'),
  read('src/modules/appSupport.ts'),
  read('src/displayEngine.ts'),
  read('server/runtime/app-data.mjs'),
  read('src-tauri/tauri.conf.json'),
  read('src-tauri/capabilities/default.json'),
  read('server/runtime/ops.mjs'),
])
const packageJson = JSON.parse(packageSource)
const tauriConfig = JSON.parse(tauriConfigSource)
const tauriCapability = JSON.parse(tauriCapabilitySource)

async function sourceFiles(directory, prefix, filePattern = /\.[jt]sx?$/) {
  const entries = await readdir(new URL(directory, root), { withFileTypes: true })
  const sources = []
  for (const entry of entries) {
    const path = `${prefix}/${entry.name}`
    if (entry.isDirectory()) {
      sources.push(...await sourceFiles(`${directory}${entry.name}/`, path, filePattern))
    } else if (entry.name.search(filePattern) >= 0 && !entry.name.endsWith('.d.ts')) {
      sources.push({ file: path, source: await read(path) })
    }
  }
  return sources
}

function duplicates(values) {
  const seen = new Set()
  const repeated = new Set()
  for (const value of values) {
    if (seen.has(value)) repeated.add(value)
    seen.add(value)
  }
  return [...repeated].sort()
}

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function assertNoDuplicates(label, values) {
  const repeated = duplicates(values)
  assert(!repeated.length, `${label} 重复：${repeated.join(', ')}`)
}

function assertSameSet(label, left, right) {
  const leftValues = [...left].sort()
  const rightValues = [...right].sort()
  assert(
    leftValues.join('\n') === rightValues.join('\n'),
    `${label} 不一致：left=${leftValues.join(', ')}, right=${rightValues.join(', ')}`,
  )
}

function assertKnown(label, values, known) {
  const unknown = [...values].filter((value) => !known.has(value)).sort()
  assert(!unknown.length, `${label} 未注册：${unknown.join(', ')}`)
}

function extractHandlerCommands(source) {
  const block = source.match(/tauri::generate_handler!\[([\s\S]*?)\]/)?.[1]
  assert(block, '无法定位 Tauri generate_handler 列表')
  return [...block.matchAll(/crate::(?:[a-z0-9_]+::)*([a-z0-9_]+)/g)].map((match) => match[1])
}

function extractBackendCalls(source, label) {
  const calls = [...source.matchAll(/\bcallBackend(?:<[\s\S]*?>)?\s*\(/g)]
  const names = [...source.matchAll(/\bcallBackend(?:<[\s\S]*?>)?\s*\(\s*(['"])([a-z_]+)\1/g)]
    .map((match) => match[2])
  assert(calls.length === names.length, `${label} 的 callBackend 必须使用静态字符串命令名`)
  assertNoDuplicates(`${label} callBackend 命令`, names)
  return new Set(names)
}

function numericConstant(source, pattern, label) {
  const match = source.match(pattern)
  assert(match, `无法读取 ${label}`)
  return Number(match[1].replaceAll('_', ''))
}

function quotedValues(source, pattern, label) {
  const match = source.match(pattern)
  assert(match, `无法读取 ${label}`)
  return [...match[1].matchAll(/['"]([^'"]+)['"]/g)].map((entry) => entry[1]).sort()
}

const domainEntries = (await readdir(new URL('server/domain/', root), { withFileTypes: true }))
  .filter((entry) => entry.isFile() && /^[a-z][a-z-]*\.mjs$/.test(entry.name))
  .map((entry) => entry.name)
  .sort()
const { createServerCommandContext } = await import('../server/runtime/core.mjs')
const serverCommandContext = createServerCommandContext()
const serverCommandNames = []
const domainFactories = []

for (const fileName of domainEntries) {
  const domainSource = await read(`server/domain/${fileName}`)
  const proxy = domainSource.trim().match(
    /^export \{ (create[A-Za-z]+Repository) as (create[A-Za-z]+Commands) \} from '\.\/([a-z][a-z-]*)\.repository\.mjs'$/,
  )
  assert(proxy, `server/domain/${fileName} 必须只直接导出对应 repository command factory`)
  const [, repositoryFactory, commandFactory, repositoryBase] = proxy
  // 中文注释：业务域允许使用可读的 kebab-case，repository 兼容既有的紧凑文件名。
  const domainBase = fileName.slice(0, -4)
  assert(
    domainBase === repositoryBase || domainBase.replaceAll('-', '') === repositoryBase.replaceAll('-', ''),
    `server/domain/${fileName} repository 名称不一致`,
  )
  const repositoryFile = `server/domain/${repositoryBase}.repository.mjs`
  const repositorySource = await read(repositoryFile)
  assert(
    new RegExp(`export\\s+function\\s+${repositoryFactory}\\s*\\(\\s*ctx\\s*(?:,|\\))`).test(repositorySource),
    `${repositoryFile} 缺少 ${repositoryFactory}`,
  )
  assert(
    serverSource.includes(`import { ${commandFactory} } from './domain/${fileName}'`),
    `server/lan-server.mjs 未导入 ${commandFactory}`,
  )
  // 只匹配同一组解构花括号，避免跨过局部解构把其他函数的变量误作注入依赖。
  const dependencies = repositorySource.match(/const\s*\{([^{}]*?)\}\s*=\s*ctx\b/)?.[1]
    ?.split(',')
    .map((entry) => entry.replace(/\/\/.*$/g, '').trim().split(':')[0].trim())
    .filter((name) => /^[A-Za-z_$][\w$]*$/.test(name)) ?? []
  const missingDependencies = dependencies.filter((name) => !(name in serverCommandContext))
  assert(
    !missingDependencies.length,
    `${repositoryFile} 依赖未在 createServerCommandContext 注册：${missingDependencies.join(', ')}`,
  )
  const commands = [...repositorySource.matchAll(/\n\s{4}async\s+([a-z_]+)\s*\(/g)]
    .map((match) => match[1])
  assert(commands.length, `${repositoryFile} 没有注册业务命令`)
  serverCommandNames.push(...commands)
  domainFactories.push(commandFactory)
}
assertNoDuplicates('Node 业务命令', serverCommandNames)
const serverCommands = new Set(serverCommandNames)

const registeredBlock = serverSource.match(/const commands = mergeCommandDomains\(\{([\s\S]*?)\n\}\)/)?.[1]
assert(registeredBlock, '无法定位 Node command domain 注册表')
const registeredFactories = [...registeredBlock.matchAll(/:\s*(create[A-Za-z]+Commands)\(commandContext\)/g)]
  .map((match) => match[1])
assertSameSet('Node command domain 注册', domainFactories, registeredFactories)

const rustEntries = (await readdir(new URL('src-tauri/src/', root), { withFileTypes: true }))
  .filter((entry) => entry.isFile() && entry.name.endsWith('.rs'))
  .map((entry) => entry.name)
  .sort()
const rustSources = await sourceFiles('src-tauri/src/', 'src-tauri/src', /\.rs$/)
const rustSource = rustSources.map(({ source }) => source).join('\n')
const desktopServiceSources = rustSources
  .filter(({ file }) => file === 'src-tauri/src/desktop_service.rs' || file.startsWith('src-tauri/src/desktop_service/'))
  .map(({ source }) => source)
  .join('\n')
assertSameSet(
  'Rust 桌面壳模块白名单',
  rustEntries,
  new Set([
    'bootstrap.rs',
    'desktop_feedback.rs',
    'desktop_menu.rs',
    'desktop_service.rs',
    'desktop_service_support.rs',
    'file_commands.rs',
    'file_io.rs',
    'lib.rs',
    'library_file_download.rs',
    'main.rs',
    'webview_download.rs',
  ]),
)
const nativeCommands = extractHandlerCommands(bootstrapSource)
assertNoDuplicates('Tauri 原生命令', nativeCommands)
const nativeCommandSet = new Set(nativeCommands)
const nativeDefinitions = new Set(
  [...rustSource.matchAll(/#\[tauri::command\]\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([a-z_]+)/g)]
    .map((match) => match[1]),
)
assertSameSet('Tauri command 定义与 handler', nativeDefinitions, nativeCommandSet)

const expectedNativeCommands = new Set([
  'export_text_file',
  'import_text_file',
  'local_service_status',
  'restart_local_service',
  'open_library_file_download',
])
assertSameSet('Rust 原生能力白名单', nativeCommandSet, expectedNativeCommands)
const collisions = [...nativeCommandSet].filter((command) => serverCommands.has(command))
assert(!collisions.length, `Rust 不得重复实现 Node 业务命令：${collisions.join(', ')}`)
assert(!/\bmysql\s*=|\bmysql_async\s*=|\bsqlx\s*=/.test(cargoSource), 'Rust 桌面壳不得依赖数据库驱动')
assert(!cargoSource.includes('protocol-asset'), 'Node 统一提供媒体后，Rust 不得重新启用本地 asset protocol')
assert(
  !rustSources.some(({ file }) => /(?:_commands|schema_migrations|db_helpers)\.rs$/.test(file) && file !== 'src-tauri/src/file_commands.rs'),
  'Rust 数据命令或数据库 helper 不应重新进入桌面壳',
)
assert(!/\brunImportQueueOnce\b|\brun_import_queue\b/.test(rustSource), '后台导入队列只能由 Node 执行')

assert(cargoSource.includes('tauri-plugin-single-instance'), '桌面壳缺少单实例插件')
assert(cargoSource.includes('tauri-plugin-notification'), '桌面壳缺少原生通知插件')
assert(bootstrapSource.includes('tauri_plugin_log::Builder'), '桌面日志必须在所有构建中启用')
assert(bootstrapSource.includes('tauri_plugin_single_instance::init'), '单实例插件未初始化')
assert(bootstrapSource.includes('tauri_plugin_notification::init'), '原生通知插件未初始化')
assert(!tauriConfig.app?.security?.assetProtocol, 'Tauri asset protocol 应保持关闭')
assert(!/\basset:|asset\.localhost/.test(`${tauriConfig.app?.security?.csp ?? ''}`), 'Tauri CSP 不应保留 asset protocol')
assertSameSet(
  'Tauri capability 最小权限',
  new Set(tauriCapability.permissions ?? []),
  new Set([
    'core:default',
    'notification:allow-is-permission-granted',
    'notification:allow-request-permission',
    'notification:allow-notify',
    'notification:allow-cancel',
    'notification:allow-register-action-types',
    'notification:allow-register-listener',
  ]),
)
assert(configSource.includes('LOCAL_DESKTOP ? 0 : 4174'), '桌面 sidecar 必须使用操作系统分配端口')
assert(desktopServiceSources.includes('.env("MOBILE_PORT", "0")'), 'Rust sidecar 启动参数必须使用动态端口')
const appleDesktopSource = await read('apple-client/Sources/ShicaiAppleUI/DesktopServiceController.swift')
assert(appleDesktopSource.includes('"MOBILE_PORT": "0"'), 'Swift sidecar 启动参数必须使用动态端口')
assert(!appleDesktopSource.includes('NWListener'), 'Swift sidecar 不得用 NWListener 预占端口')
assert(appleDesktopSource.includes('SHICAI_DESKTOP_READY'), 'Swift 缺少桌面启动握手解析')
assert(serverSource.includes('SHICAI_DESKTOP_READY '), 'Node 缺少桌面启动握手')
assert(rustSource.includes('SHICAI_DESKTOP_READY '), 'Rust 缺少桌面启动握手解析')
assert(desktopServiceSources.includes('SHICAI_SIDECAR_MAX_RESTARTS'), 'sidecar 缺少可配置崩溃保护')
assert(desktopServiceSources.includes('restart_local_service'), 'sidecar 缺少显式恢复命令')
assert(desktopServiceSources.includes('.env("APP_CURRENT_VERSION"'), 'Rust sidecar 未传递桌面应用版本')
assert(configSource.includes('export const APP_CURRENT_VERSION'), 'Node 配置缺少桌面应用版本')
assert(serverOpsSource.includes('APP_CURRENT_VERSION ||'), '桌面运维状态未优先使用应用清单版本')
assert(serverSource.includes('TAURI_PARENT_PID'), 'Node sidecar 缺少父进程存活监控')
assert(serverSource.includes("process.once('SIGTERM'"), 'Node sidecar 缺少优雅退出处理')

const frontendSources = await sourceFiles('src/', 'src')
const frontendCommands = extractBackendCalls(backendHooksSource, 'src/modules/backendHooks.ts')
const productionFrontendSources = frontendSources.filter(({ file }) => !/\.test\.[jt]sx?$/.test(file))
const directBackendImportPattern =
  /import\s+\{[^}]*\bcallBackend\b[^}]*\}\s+from\s+['"](?:\.\.?\/)+backend['"]/
assert(
  directBackendImportPattern.test(backendHooksSource),
  'src/modules/backendHooks.ts 必须是前端唯一的 callBackend 编排入口',
)
const unexpectedImports = productionFrontendSources
  .filter(({ file }) => file !== 'src/modules/backendHooks.ts')
  .filter(({ source }) => directBackendImportPattern.test(source))
  .map(({ file }) => file)
assert(!unexpectedImports.length, `callBackend 只能由 backendHooks 编排：${unexpectedImports.join(', ')}`)
const unexpectedCalls = productionFrontendSources
  .filter(({ file }) => !['src/backend.ts', 'src/modules/backendHooks.ts'].includes(file))
  .filter(({ source }) => /\bcallBackend(?:<[\s\S]*?>)?\s*\(/.test(source))
  .map(({ file }) => file)
assert(!unexpectedCalls.length, `callBackend 调用位置不合法：${unexpectedCalls.join(', ')}`)

assertKnown('前端业务命令', [...frontendCommands].filter((name) => !expectedNativeCommands.has(name)), serverCommands)
assertKnown('前端原生命令', [...frontendCommands].filter((name) => expectedNativeCommands.has(name)), nativeCommandSet)
const nativeFrontendSet = new Set(
  [...backendSource.match(/NATIVE_TAURI_COMMANDS\s*=\s*new Set<[^>]+>\(\[([\s\S]*?)\]\)/)?.[1]
    ?.matchAll(/['"]([a-z_]+)['"]/g) ?? []].map((match) => match[1]),
)
assertSameSet(
  'callBackend 原生命令路由',
  nativeFrontendSet,
  new Set(['export_text_file', 'import_text_file', 'open_library_file_download']),
)

const retryableBlock = commandMetadataSource.match(/RETRYABLE_COMMAND_NAMES\s*=\s*\[([\s\S]*?)\]/)?.[1]
assert(retryableBlock, '无法读取 RETRYABLE_COMMAND_NAMES')
const retryableCommands = new Set(
  [...retryableBlock.matchAll(/['"]([a-z_]+)['"]/g)].map((match) => match[1]),
)
assertKnown('可重试命令', retryableCommands, serverCommands)

const directEndpoints = [...backendSource.matchAll(/resolveApiBase\(\)\}\/api\/([a-z_]+)/g)]
  .map((match) => match[1])
for (const endpoint of new Set(directEndpoints)) {
  assert(
    serverSource.includes(`url.pathname === '/api/${endpoint}'`),
    `前端固定 API endpoint 未在 Node 注册：${endpoint}`,
  )
}

const frontendMaxWeight = numericConstant(frontendRandomSource, /const MAX_RANDOM_WEIGHT = ([\d_]+)/, 'frontend MAX_RANDOM_WEIGHT')
const appMaxWeight = numericConstant(appSupportSource, /const MAX_RANDOM_WEIGHT = ([\d_]+)/, 'app MAX_RANDOM_WEIGHT')
const serverMaxWeight = numericConstant(serverRandomSource, /const MAX_RANDOM_WEIGHT = ([\d_]+)/, 'server MAX_RANDOM_WEIGHT')
assert(
  frontendMaxWeight === serverMaxWeight && appMaxWeight === serverMaxWeight,
  `MAX_RANDOM_WEIGHT 前后端不一致：frontend=${frontendMaxWeight}, app=${appMaxWeight}, server=${serverMaxWeight}`,
)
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
assert(frontendRandomVersion === serverRandomVersion, 'RANDOM_ENGINE_VERSION 前后端不一致')
for (const [label, pattern] of [
  ['RandomFairnessMode', /export type RandomFairnessMode = ([^\n]+)/],
  ['RandomWeightMode', /export type RandomWeightMode = ([^\n]+)/],
  ['RandomExcludeScope', /export type RandomExcludeScope = ([^\n]+)/],
]) {
  const values = quotedValues(frontendRandomSource, pattern, `frontend ${label}`)
  for (const value of values) {
    assert(serverRandomSource.includes(`'${value}'`), `server random 缺少 ${label}.${value}`)
  }
}

const frontendDisplayVersion = numericConstant(
  displaySource,
  /export const DISPLAY_CONFIG_VERSION = (\d+)/,
  'frontend DISPLAY_CONFIG_VERSION',
)
const serverDisplayVersion = numericConstant(
  serverAppDataSource,
  /const DISPLAY_CONFIG_VERSION = (\d+)/,
  'server DISPLAY_CONFIG_VERSION',
)
assert(frontendDisplayVersion === serverDisplayVersion, 'DISPLAY_CONFIG_VERSION 前后端不一致')

for (const migration of SCHEMA_MIGRATIONS) {
  assert(
    operationsDoc.includes(`\`${migration.version} ${migration.name}\``),
    `数据库迁移文档缺少：${migration.version} ${migration.name}`,
  )
}
for (const topic of ['Node 是唯一业务实现源', 'Rust 原生能力白名单', 'SHICAI_SIDECAR_MAX_RESTARTS']) {
  assert(operationsDoc.includes(topic), `docs/operations.md 缺少架构契约：${topic}`)
}

assert(packageJson.scripts?.['check:backend-parity']?.includes('scripts/check-backend-parity.mjs'), '缺少后端契约检查脚本')
assert(packageJson.scripts?.build?.includes('npm run check:backend-parity'), 'build 必须运行后端契约检查')
assert(validateOpsSource.includes('npm run check:backend-parity'), 'validate-ops 必须运行后端契约检查')
assert(workflowSource.includes('npm run check:backend-parity'), 'Structure Governance workflow 必须运行后端契约检查')

console.log(`Backend contract passed: ${serverCommands.size} Node business commands, ${nativeCommandSet.size} Rust native commands.`)
