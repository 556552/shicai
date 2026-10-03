import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const appleRoot = path.join(projectRoot, 'apple-client')
const requireXcode = process.argv.includes('--require-xcode')

execFileSync(process.execPath, [path.join(projectRoot, 'scripts/generate-apple-command-contract.mjs'), '--check'], { stdio: 'inherit' })
execFileSync(process.execPath, [path.join(projectRoot, 'scripts/generate-apple-calendar-facts.mjs'), '--check'], { stdio: 'inherit' })
execFileSync(process.execPath, [path.join(projectRoot, 'scripts/generate-apple-assets.mjs'), '--check'], { stdio: 'inherit' })

const swiftFiles = await sourceFiles(path.join(appleRoot, 'Sources'), '.swift')
const verificationSwiftFiles = [
  ...swiftFiles,
  ...await sourceFiles(path.join(appleRoot, 'Tests'), '.swift'),
  ...await sourceFiles(path.join(appleRoot, 'UITests'), '.swift'),
  ...await sourceFiles(path.join(appleRoot, 'WatchUITests'), '.swift'),
]
if (!swiftFiles.length) throw new Error('Apple 原生客户端缺少 Swift 源码')
const swiftSource = (await Promise.all(swiftFiles.map((file) => readFile(file, 'utf8')))).join('\n')
const runtimeSwiftSource = (await Promise.all(swiftFiles
  .filter((file) => !file.includes(`${path.sep}Generated${path.sep}`))
  .map((file) => readFile(file, 'utf8')))).join('\n')
const workspaceStoreSource = await readFile(path.join(appleRoot, 'Sources', 'ShicaiAppleUI', 'WorkspaceStore.swift'), 'utf8')
const macAppSource = await readFile(path.join(appleRoot, 'Sources', 'ShicaiMac', 'ShicaiMacApp.swift'), 'utf8')
const mobileAppSource = await readFile(path.join(appleRoot, 'Sources', 'ShicaiMobile', 'ShicaiMobileApp.swift'), 'utf8')
const nativeWorkflow = await readFile(path.join(projectRoot, '.github', 'workflows', 'apple-native.yml'), 'utf8')
await validateAppleCommandCoverage(runtimeSwiftSource)
for (const forbidden of ['WKWebView', 'WebView(', 'SFSafariViewController']) {
  if (swiftSource.includes(forbidden)) throw new Error(`Apple 原生客户端不得以内嵌网页替代原生界面：${forbidden}`)
}
for (const required of ['NavigationSplitView', 'fileImporter', 'BackendClient', 'DesktopServiceController']) {
  if (!swiftSource.includes(required)) throw new Error(`Apple 原生客户端缺少核心能力：${required}`)
}
for (const required of ['@SceneStorage', 'ShicaiMacWindow', 'ShicaiMobileWindow', 'PrivacyDisclosureView']) {
  if (!swiftSource.includes(required)) throw new Error(`Apple 场景或隐私体验缺少：${required}`)
}
for (const required of ['FeedbackWatchStorage', 'WatchConnectivity', 'FeedbackComplication', 'FeedbackAppleView', '.append_feedback_events', '.load_feedback_state', '.save_feedback_settings']) {
  if (!swiftSource.includes(required)) throw new Error(`Apple Watch 反馈闭环缺少：${required}`)
}
for (const required of ['NSFileCoordinator', 'FeedbackWatchIntentSync', 'FeedbackWatchLocalReminderScheduler', 'FeedbackWatchOutboxDiagnostics', '.export_feedback_archive', '.import_feedback_archive', 'N-of-1']) {
  if (!swiftSource.includes(required)) throw new Error(`Apple Watch 生产反馈闭环缺少：${required}`)
}
for (const required of ['@FocusedValue(\\.shicaiWorkspaceStore)', '.focusedValue(\\.shicaiWorkspaceStore, store)', 'ShicaiMacCommands']) {
  if (!macAppSource.includes(required)) throw new Error(`macOS 活动窗口菜单路由缺少：${required}`)
}
if (/Task \{ (?:try\? )?await store\./.test(macAppSource)) {
  throw new Error('macOS App 级菜单不得引用不存在的全局 store；必须通过 FocusedValue 路由到活动窗口')
}
for (const command of ['rename_group', 'copy_group', 'archive_group', 'delete_group', 'clear_group_items', 'merge_groups', 'save_group_display_config', 'add_complex_items', 'get_material_detail', 'update_complex_item', 'batch_update_items', 'batch_replace_items', 'batch_update_item_weights', 'batch_delete_items', 'move_items', 'move_items_to_new_group', 'load_material_versions', 'restore_material_version', 'update_item_meta']) {
  if (!workspaceStoreSource.includes(`.${command}`)) throw new Error(`Apple 素材管理缺少后端能力：${command}`)
}
for (const required of ['MaterialAssetPreview', 'MaterialImageUpload', 'readMaterialImages', 'GroupDisplayConfigSheet', 'MergeGroupsSheet']) {
  if (!swiftSource.includes(required)) throw new Error(`Apple 图文素材或素材库管理体验缺少：${required}`)
}
for (const command of ['load_quote_page', 'rename_quote_group', 'delete_quote_group', 'export_quote_group', 'pick_quote_spotlight', 'save_quote_spotlight_preference', 'record_quote_click', 'load_memory_timeline', 'update_memory_review_status', 'undo_last_memory_review', 'update_memory_plan_note', 'export_memory_reviews', 'backfill_memory_plans', 'adjust_memory_weights', 'batch_handle_memory_leeches']) {
  if (!workspaceStoreSource.includes(`.${command}`)) throw new Error(`Apple 语录或记忆管理缺少后端能力：${command}`)
}
for (const command of ['list_background_assets', 'upload_background_asset', 'update_background_asset', 'delete_background_asset', 'pick_background_asset']) {
  if (!workspaceStoreSource.includes(`.${command}`)) throw new Error(`Apple 背景资源管理缺少后端能力：${command}`)
}
for (const required of ['QuoteSpotlightSettingsSheet', 'QuoteSpotlightDetailSheet', 'BackgroundEditorSheet', 'BackgroundUploadSheet', 'BackgroundPreviewSheet']) {
  if (!swiftSource.includes(required)) throw new Error(`Apple 语录聚焦或背景管理体验缺少：${required}`)
}
for (const command of ['check_import_capacity', 'load_import_session_detail', 'update_import_session_priority', 'retry_import_item', 'get_import_item_asset', 'cleanup_import_session_staging', 'cleanup_import_sessions']) {
  if (!workspaceStoreSource.includes(`.${command}`)) throw new Error(`Apple 导入任务管理缺少后端能力：${command}`)
}
for (const required of ['ImageImportReviewSheet', 'ImportStagedAssetPreview', 'client.stageImportAsset(', 'combinesAsGallery', 'apple-native-images']) {
  if (!swiftSource.includes(required)) throw new Error(`Apple 图片导入流水线缺少：${required}`)
}
for (const required of ['restoreBackupArchive', 'api/restore_backup_zip', 'prepareDiagnosticBundle', '.export_diagnostic_bundle']) {
  if (!swiftSource.includes(required)) throw new Error(`Apple 备份恢复或诊断导出缺少：${required}`)
}
if (!swiftSource.includes('timeoutInterval = 600')) {
  throw new Error('Apple 备份恢复超时必须与 Web 的 10 分钟对齐')
}
if (!swiftSource.includes('等待备份恢复结果超时；恢复可能已经完成，请先刷新数据后再决定是否重试')) {
  throw new Error('Apple 备份恢复超时必须提示先刷新再决定是否重试')
}
if (workspaceStoreSource.includes('guard materialSearch.isEmpty, snapshot.materialHasMore')) {
  throw new Error('Apple 素材搜索不得在有搜索词时停止分页')
}
if (!workspaceStoreSource.includes('reloadMaterialsForCurrentSearch') || !workspaceStoreSource.includes('debounce(for: .milliseconds(250)')) {
  throw new Error('Apple 素材搜索缺少服务端分页与 250ms 防抖')
}
for (const command of ['load_history_detail', 'clear_history', 'load_access_audit', 'revoke_access_sessions', 'save_access_mode', 'run_media_consistency_check', 'load_operation_journal', 'undo_operation']) {
  if (!workspaceStoreSource.includes(`.${command}`)) throw new Error(`Apple 历史或数据治理缺少后端能力：${command}`)
}
for (const command of ['create_material_category', 'rename_material_category', 'delete_material_category', 'assign_groups_to_category', 'load_tag_center', 'rename_tag', 'merge_tags', 'delete_tag', 'update_tag_meta', 'cleanup_unused_tags', 'list_auto_tag_rules', 'save_auto_tag_rule', 'delete_auto_tag_rule', 'apply_auto_tag_rules']) {
  if (!workspaceStoreSource.includes(`.${command}`)) throw new Error(`Apple 分类、标签或自动规则缺少后端能力：${command}`)
}
if (!workspaceStoreSource.includes('.load_tag_suggestions')) throw new Error('Apple 标签管理缺少服务端建议能力')
for (const command of ['load_analytics_report', 'load_random_stats', 'clear_random_stats']) {
  if (!workspaceStoreSource.includes(`.${command}`)) throw new Error(`Apple 分析或公平性统计缺少后端能力：${command}`)
}
if (!workspaceStoreSource.includes('.record_display_observation')) throw new Error('Apple 原生展示模式缺少质量反馈能力')
for (const required of ['ResultPresentationView', 'AppleResultDisplayMode', 'AppleResultDensity', 'accessibilityReduceMotion', 'result.presentation']) {
  if (!swiftSource.includes(required)) throw new Error(`Apple 原生全屏展示缺少：${required}`)
}
const presentationSource = await readFile(path.join(appleRoot, 'Sources', 'ShicaiAppleUI', 'ResultPresentationView.swift'), 'utf8')
if (!presentationSource.includes('presentationBackground.ignoresSafeArea()') || /^\s*\.ignoresSafeArea\(\)/m.test(presentationSource)) {
  throw new Error('Apple 演示只有背景可以忽略安全区，交互控件必须保持在安全区内')
}
if (workspaceStoreSource.includes('prepareGenerationPresentation()') || workspaceStoreSource.includes('generationAssetData')) {
  throw new Error('Apple 演示不得截断预加载列表；详情和附件应由可见视图按需加载')
}
for (const required of ['media.assets(for: item)', 'media.image(for: asset, pixelSize: pixelSize, reload: retry > 0)', '.onDisappear { assets = [] }', '.onDisappear { image = nil }', 'presentationContent.id(store.generationPresentationRevision)']) {
  if (!presentationSource.includes(required)) throw new Error(`Apple 演示按需加载或失效清理缺少：${required}`)
}
// 中文注释：列表分页、候选解码和秘密代际是用户可见行为，防止回到固定前缀预下载或旧状态导出。
const workspaceViewSource = await readFile(path.join(appleRoot, 'Sources', 'ShicaiAppleUI', 'AppleWorkspaceView.swift'), 'utf8')
const remoteImageSource = await readFile(path.join(appleRoot, 'Sources', 'ShicaiAppleUI', 'RemoteAssetImage.swift'), 'utf8')
const capabilitiesSource = await readFile(path.join(appleRoot, 'Sources', 'ShicaiAppleUI', 'OpenCapabilitiesView.swift'), 'utf8')
if (workspaceStoreSource.includes('assets.prefix(16)') || !workspaceViewSource.includes('await store.loadMoreBackgrounds()')) {
  throw new Error('Apple 背景必须按可见卡片取图并允许继续分页，不能截断前 16 张或首 200 项')
}
for (const required of ['media.image(paths: paths, pixelSize: pixelSize, reload: retry > 0)', '.onDisappear { image = nil }', 'loadFailed = true', 'retry += 1']) {
  if (!remoteImageSource.includes(required)) throw new Error(`Apple 共用图片加载缺少取消、解码回退或失败重试：${required}`)
}
if (!workspaceViewSource.includes('await store.prepareBackupArchiveFile()')
  || !workspaceViewSource.includes('FileWrapper(url: archive.url')
  || !workspaceStoreSource.includes('cancelBackupArchiveExport()')
  || !workspaceStoreSource.includes('backupArchiveFile = nil')
  || !workspaceStoreSource.includes('backupArchiveRevision == revision')) {
  throw new Error('Apple 备份必须以本次成功的临时文件导出，取消与过期请求须清理')
}
for (const required of ['class TemporaryBackupArchive', 'handle.write(contentsOf: chunk)', 'maximumBackupArchiveBytes', 'completionHandler(nil)']) {
  if (!swiftSource.includes(required)) throw new Error(`Apple 备份分块落盘与预算保护缺少：${required}`)
}
if (!capabilitiesSource.includes('issueTokenTask?.cancel()')
  || !workspaceStoreSource.includes('issuedAPITokenRevision &+= 1')
  || !workspaceStoreSource.includes('issuedAPITokenRevision == revision')) {
  throw new Error('Apple token 页面关闭必须取消请求并拒绝迟到响应')
}
for (const command of ['load_config_templates', 'save_config_template', 'copy_config_template', 'delete_config_template', 'apply_config_template']) {
  if (!workspaceStoreSource.includes(`.${command}`)) throw new Error(`Apple 配置模板缺少后端能力：${command}`)
}
for (const command of ['load_open_capabilities', 'save_open_capabilities', 'issue_api_token', 'test_open_webhook']) {
  if (!workspaceStoreSource.includes(`.${command}`)) throw new Error(`Apple 开放能力缺少后端能力：${command}`)
}
for (const command of ['test_connection', 'initialize_database']) {
  if (!workspaceStoreSource.includes(`.${command}`)) throw new Error(`Apple 数据库连接缺少后端能力：${command}`)
}
for (const required of ['DatabaseSettingsView', 'DatabaseConfiguration', 'SecureField', '切换连接不会删除原数据库']) {
  if (!swiftSource.includes(required)) throw new Error(`Apple 数据库配置安全体验缺少：${required}`)
}
for (const required of ['OpenCapabilitiesView', 'OpenWebhookSettings', 'IssuedAPIToken', 'bookmarklet(token:', 'privacySensitive()']) {
  if (!swiftSource.includes(required)) throw new Error(`Apple API 或 Webhook 安全体验缺少：${required}`)
}
for (const required of ['ConfigTemplateCenterSheet', 'selectedMixedGroupIDs', 'randomFairnessMode', 'recentHistoryExcludeCount', 'preparedImportSegments']) {
  if (!swiftSource.includes(required)) throw new Error(`Apple 高级生成或模板体验缺少：${required}`)
}
for (const required of ['import Charts', 'AnalyticsDashboardSheet', 'RandomFairnessView']) {
  if (!swiftSource.includes(required)) throw new Error(`Apple 原生分析视图缺少：${required}`)
}
if (swiftSource.includes('standardOutput = Pipe()') || swiftSource.includes('standardError = Pipe()')) {
  throw new Error('Apple sidecar 不得把日志写入无人消费的 Pipe')
}
if (swiftSource.includes('NWListener')) throw new Error('Apple sidecar 不得用 NWListener 预占端口')
if (!swiftSource.includes('"MOBILE_PORT": "0"')) throw new Error('Apple sidecar 必须把端口交给 Node listen(0)')
if (!swiftSource.includes('SHICAI_DESKTOP_READY')) throw new Error('Apple sidecar 缺少桌面启动握手解析')
if (!swiftSource.includes('rotateServiceLogIfNeeded')) throw new Error('Apple sidecar 缺少运行期日志轮转')
if (!swiftSource.includes('local-service.log')) throw new Error('Apple sidecar 缺少可轮转诊断日志')
for (const required of ['DesktopServiceRestartPolicy', 'DesktopServiceClientRegistry', 'ReconnectResult', 'clientRegistry.register(client)', 'clientRegistry.reconnectAll', 'result.successfulCount > 0', 'requiredClientError', 'terminationHandler', 'scheduleRestart']) {
  if (!swiftSource.includes(required)) throw new Error(`Apple sidecar 退出监督缺少：${required}`)
}
for (const input of ['server/**', 'shared/**', 'package*.json', 'scripts/bundle-local-service.mjs', 'scripts/sidecar-stubs/**']) {
  if (nativeWorkflow.split(`- ${input}`).length - 1 < 2) {
    throw new Error(`Apple 原生 CI 的 pull_request/push 路径均须覆盖 sidecar 输入：${input}`)
  }
}

const projectSpec = await readFile(path.join(appleRoot, 'project.yml'), 'utf8')
for (const required of ['ShicaiMac:', 'ShicaiMobile:', 'ShicaiWatch:', 'ShicaiWatchWidget:', 'TARGETED_DEVICE_FAMILY: 1,2', 'TARGETED_DEVICE_FAMILY: 4', 'UIApplicationSupportsMultipleScenes: true', 'NSAllowsLocalNetworking: true', 'ASSETCATALOG_COMPILER_APPICON_NAME: AppIcon']) {
  if (!projectSpec.includes(required)) throw new Error(`Apple 工程配置缺少：${required}`)
}
for (const [name, requiredValues] of [
  ['ShicaiMac-Info.plist', ['$(MARKETING_VERSION)', '$(CURRENT_PROJECT_VERSION)', 'LSMultipleInstancesProhibited']],
  ['ShicaiMobile-Info.plist', ['$(MARKETING_VERSION)', '$(CURRENT_PROJECT_VERSION)', 'NSAllowsLocalNetworking', 'UIApplicationSupportsMultipleScenes']],
  ['ShicaiWatch-Info.plist', ['$(MARKETING_VERSION)', '$(CURRENT_PROJECT_VERSION)', 'WKCompanionAppBundleIdentifier']],
  ['ShicaiWatchWidget-Info.plist', ['$(MARKETING_VERSION)', '$(CURRENT_PROJECT_VERSION)', 'com.apple.widgetkit-extension']],
]) {
  const plist = await readFile(path.join(appleRoot, 'Configuration', name), 'utf8')
  for (const required of requiredValues) {
    if (!plist.includes(required)) throw new Error(`${name} 缺少：${required}`)
  }
  execFileSync('plutil', ['-lint', path.join(appleRoot, 'Configuration', name)], { stdio: 'ignore' })
}
const packageManifest = await readFile(path.join(appleRoot, 'Package.swift'), 'utf8')
if (packageManifest.includes('unsafeFlags')) throw new Error('Apple Swift package 产品不得使用 unsafeFlags')
if (!packageManifest.includes('swiftLanguageModes: [.v5]')) throw new Error('Apple Swift package 必须显式使用 Swift 5 语言模式')
for (const required of ['.watchOS(.v10)', 'ShicaiFeedbackWatchCore', 'ShicaiFeedbackWatchCoreTests']) {
  if (!packageManifest.includes(required)) throw new Error(`Apple Watch Swift Package 缺少：${required}`)
}
const simulatorRunner = await readFile(path.join(projectRoot, 'scripts', 'run-apple-simulator-tests.mjs'), 'utf8')
for (const family of ['iPhone', 'iPad']) {
  if (!simulatorRunner.includes(family)) throw new Error(`Apple 模拟器测试缺少 ${family}`)
}
const watchRunner = await readFile(path.join(projectRoot, 'scripts', 'run-apple-watch-tests.mjs'), 'utf8')
for (const required of ['Apple Watch', 'platform=watchOS Simulator', "scheme: 'ShicaiWatch'"]) {
  if (!watchRunner.includes(required)) throw new Error(`Apple Watch 模拟器测试缺少：${required}`)
}
for (const layout of ['iphone-portrait', 'iphone-landscape', 'ipad-regular-landscape', 'ipad-compact-landscape']) {
  if (!simulatorRunner.includes(`'${layout}'`)) throw new Error(`Apple 模拟器视觉矩阵缺少 ${layout}`)
}
if (!mobileAppSource.includes('SHICAI_UI_TEST_LAYOUT') || !mobileAppSource.includes('horizontalSizeClass, .compact')) {
  throw new Error('iPad 紧凑窗口视觉测试缺少公开 size class 适配')
}
const nativeTestSupport = await readFile(path.join(projectRoot, 'scripts', 'apple-native-test-support.mjs'), 'utf8')
for (const variant of ['standard', 'dark', 'high-contrast', 'reduced-transparency', 'reduced-motion', 'large-text']) {
  if (!nativeTestSupport.includes(`'${variant}'`)) throw new Error(`Apple UI 测试矩阵缺少 ${variant}`)
}
const uiTestSource = (await Promise.all((await sourceFiles(path.join(appleRoot, 'UITests'), '.swift')).map((file) => readFile(file, 'utf8')))).join('\n')
const unitTestSource = (await Promise.all((await sourceFiles(path.join(appleRoot, 'Tests'), '.swift')).map((file) => readFile(file, 'utf8')))).join('\n')
for (const required of [
  'testDesktopServiceRestartPolicyIsBoundedAndBacksOff',
  'testDesktopServiceReconnectsAllLiveClientsAcrossEndpointGenerations',
  'testDesktopServiceReconnectFailureDoesNotBlockLaterClient',
  'testRapidGroupSelectionCoalescesPersistenceAndRejectsOldPage',
  'testNewestMaterialSearchPageWinsWhenResponsesFinishOutOfOrder',
  'testNewestHistoryPageWinsWhenResponsesFinishOutOfOrder',
  'testAuthenticatedResourcesHonorConfiguredConcurrencyLimit',
  'testConcurrentCredentialAddConflictRetriesLatestUpdate',
  'testSuccessfulJSONResponseRejectsHTMLBody',
  'testFourConcurrentExpiredRequestsShareOneAuthenticationRefresh',
  'testOutboxEnvelopeChecksumStaysStableAcrossRoundTrips',
  'testCorruptPrimaryAndBackupOutboxDoesNotResetQueue',
]) {
  if (!unitTestSource.includes(required)) throw new Error(`Apple 可靠性回归测试缺少：${required}`)
}
for (const required of ['withAuthenticationRefresh', 'status == 401', 'testExpiredSessionReauthenticatesOnceBeforeReplayingCommand', 'testExpiredSessionRefreshAlsoCoversAuthenticatedResources', 'testConcurrentExpiredRequestsReuseOneRefreshedSession']) {
  if (!`${swiftSource}\n${unitTestSource}`.includes(required)) throw new Error(`Apple 认证过期恢复缺少：${required}`)
}
for (const required of ['PixelBaseline.verify', 'SHICAI_REQUIRE_PIXEL_BASELINES', 'SHICAI_PIXEL_BASELINE_LAYOUT', 'workspace.screen.']) {
  if (!`${swiftSource}\n${uiTestSource}`.includes(required)) throw new Error(`Apple UI 验收缺少：${required}`)
}
for (const required of ['comparedPixels', 'anchorDistance', 'testOnePixelAnchorShiftComparesOverlappingPixels']) {
  if (!uiTestSource.includes(required)) throw new Error(`Apple 像素锚点验收缺少：${required}`)
}
for (const required of ['XCTApplicationLaunchMetric', 'XCTMemoryMetric', 'SHICAI_UI_INTERACTIVE_MAX_SECONDS', 'SHICAI_WORKSPACE_SNAPSHOT_MAX_SECONDS', 'testMacKeyboardShortcutOpensGlobalSearch', 'ResourceRequestGate']) {
  if (!`${swiftSource}\n${uiTestSource}\n${unitTestSource}`.includes(required)) throw new Error(`Apple 性能验收缺少：${required}`)
}
await validatePixelBaselineApprovals()
const pixelBaselineExporter = await readFile(path.join(projectRoot, 'scripts', 'export-apple-pixel-baselines.mjs'), 'utf8')
for (const required of ['review-manifest.json', 'approval-manifest.json', '--reviewer', '--note']) {
  if (!pixelBaselineExporter.includes(required)) throw new Error(`Apple 像素基线审核链缺少：${required}`)
}
const releaseScript = await readFile(path.join(projectRoot, 'scripts', 'build-apple-release.sh'), 'utf8')
if (!releaseScript.includes('APPLE_REQUIRE_PIXEL_BASELINES=1')) throw new Error('Apple 正式发布没有强制批准像素基线')
if (releaseScript.includes('APPLE_RELEASE_UI_VARIANTS')) throw new Error('Apple 正式发布视觉矩阵不得由环境变量缩减')
if (!releaseScript.includes('RELEASE_UI_VARIANTS="standard,dark,high-contrast,reduced-transparency,reduced-motion,large-text"')) {
  throw new Error('Apple 正式发布没有固定执行完整视觉测试矩阵')
}

let hasXcodeGen = true
try { execFileSync('xcodegen', ['--version'], { stdio: 'ignore' }) } catch { hasXcodeGen = false }
if (hasXcodeGen) {
  const generatedRoot = await mkdtemp(path.join(os.tmpdir(), 'shicai-xcodegen-'))
  try {
    execFileSync('xcodegen', [
      'generate', '--quiet',
      '--spec', path.join(appleRoot, 'project.yml'),
      '--project', generatedRoot,
      '--project-root', appleRoot,
    ], { stdio: 'inherit' })
  } finally {
    await rm(generatedRoot, { recursive: true, force: true })
  }
} else if (requireXcode) {
  throw new Error('Apple 发布检查需要安装 XcodeGen')
} else {
  console.warn('未安装 XcodeGen，跳过 .xcodeproj 生成验证。')
}

const hasFullXcode = (() => {
  try {
    return !execFileSync('xcode-select', ['-p'], { encoding: 'utf8' }).includes('CommandLineTools')
  } catch {
    return false
  }
})()

if (!hasFullXcode) {
  if (requireXcode) throw new Error('Apple 发布检查需要安装并选择完整 Xcode')
  for (const file of verificationSwiftFiles) {
    execFileSync('swiftc', ['-frontend', '-parse', '-parse-stdlib', file], { stdio: 'inherit' })
  }
  console.warn('Apple 原生源码语法检查通过；完整类型编译需在匹配 SDK 的 Xcode 环境执行。')
  process.exit(0)
}

execFileSync('swift', ['test'], { cwd: appleRoot, stdio: 'inherit' })
console.log('Apple 原生客户端契约与 Swift 测试通过。')

async function sourceFiles(directory, extension) {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const child = path.join(directory, entry.name)
    if (entry.isDirectory()) files.push(...await sourceFiles(child, extension))
    else if (entry.isFile() && entry.name.endsWith(extension)) files.push(child)
  }
  return files.sort()
}

async function validatePixelBaselineApprovals() {
  const baselineRoot = path.join(appleRoot, 'UITests', 'Baselines')
  const entries = await readdir(baselineRoot, { withFileTypes: true })
  const pngFiles = entries.filter((entry) => entry.isFile() && entry.name.endsWith('.png')).map((entry) => entry.name).sort()
  const approvalManifestPath = path.join(baselineRoot, 'approval-manifest.json')
  let manifest
  try { manifest = JSON.parse(await readFile(approvalManifestPath, 'utf8')) } catch (error) {
    if (error?.code !== 'ENOENT' || pngFiles.length) {
      throw new Error('Apple 像素基线缺少有效 approval-manifest.json', { cause: error })
    }
    return
  }
  if (manifest?.schemaVersion !== 1 || !Array.isArray(manifest.approvals) || !manifest.approvals.length) {
    throw new Error('Apple 像素基线批准清单格式无效')
  }
  const approvedFiles = []
  const keys = new Set()
  for (const approval of manifest.approvals) {
    const expectedFile = `${approval?.key ?? ''}.png`
    if (!/^[a-z0-9_.-]+$/.test(`${approval?.key ?? ''}`)
      || approval.file !== expectedFile
      || !/^[a-f0-9]{64}$/.test(`${approval.sha256 ?? ''}`)
      || !/^[a-f0-9]{40}$/.test(`${approval.sourceCommit ?? ''}`)
      || !`${approval.approvedAt ?? ''}`.trim()
      || !`${approval.reviewer ?? ''}`.trim()
      || !`${approval.note ?? ''}`.trim()
      || !`${approval.sourceXcodeVersion ?? ''}`.trim()
      || keys.has(approval.key)) {
      throw new Error(`Apple 像素基线批准记录无效：${approval?.key ?? 'unknown'}`)
    }
    const content = await readFile(path.join(baselineRoot, approval.file))
    const sha256 = createHash('sha256').update(content).digest('hex')
    if (sha256 !== approval.sha256) throw new Error(`Apple 像素基线哈希与批准记录不一致：${approval.file}`)
    keys.add(approval.key)
    approvedFiles.push(approval.file)
  }
  if (approvedFiles.sort().join('\n') !== pngFiles.join('\n')) {
    throw new Error('Apple 像素基线文件与批准清单不完全一致')
  }
}

async function validateAppleCommandCoverage(runtimeSource) {
  const contract = JSON.parse(await readFile(path.join(projectRoot, 'shared', 'apple-command-contract.json'), 'utf8'))
  const coverage = JSON.parse(await readFile(path.join(appleRoot, 'Configuration', 'command-coverage.json'), 'utf8'))
  if (coverage?.version !== 1 || !Array.isArray(coverage.replacements)) {
    throw new Error('Apple 命令覆盖清单格式无效')
  }
  const commandNames = contract.commands.map((command) => command.name)
  const knownCommands = new Set(commandNames)
  const directCommands = new Set(commandNames.filter((command) => new RegExp(`\\.${command}\\b`).test(runtimeSource)))
  const replacements = new Map()
  const classifications = new Set(['desktop-runtime', 'http-equivalent', 'native-system', 'server-internal', 'superseded'])

  for (const replacement of coverage.replacements) {
    if (!knownCommands.has(replacement?.command)
      || replacements.has(replacement.command)
      || !classifications.has(replacement.classification)
      || !`${replacement.reason ?? ''}`.trim()
      || !Array.isArray(replacement.evidence)
      || !replacement.evidence.length) {
      throw new Error(`Apple 命令替代记录无效：${replacement?.command ?? 'unknown'}`)
    }
    for (const evidence of replacement.evidence) {
      if (!`${evidence?.file ?? ''}`.trim()
        || path.isAbsolute(evidence.file)
        || evidence.file.split(/[\\/]/).includes('..')
        || !`${evidence.contains ?? ''}`.trim()) {
        throw new Error(`Apple 命令替代证据无效：${replacement.command}`)
      }
      const source = await readFile(path.join(projectRoot, evidence.file), 'utf8')
      if (!source.includes(evidence.contains)) {
        throw new Error(`Apple 命令替代证据已失效：${replacement.command} -> ${evidence.file}`)
      }
    }
    replacements.set(replacement.command, replacement)
  }

  for (const command of commandNames) {
    if (directCommands.has(command) && replacements.has(command)) {
      throw new Error(`Apple 命令已原生直连，应删除过期替代记录：${command}`)
    }
    if (!directCommands.has(command) && !replacements.has(command)) {
      throw new Error(`Apple 命令缺少原生实现或可验证替代方案：${command}`)
    }
  }
  console.log(`Apple 命令覆盖通过：${directCommands.size} 个原生直连，${replacements.size} 个受审替代，共 ${commandNames.length} 个。`)
}
