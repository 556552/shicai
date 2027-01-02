import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { MAX_IMAGE_BYTES, MAX_THUMBNAIL_BYTES, serveMediaAsset } from './media/assets.mjs'
import { libraryTicketAllowsRequest, reserveLibraryUpload, serveLibraryFile } from './media/library-files.mjs'
import { createLibraryFilesCommands } from './domain/library-files.mjs'
import { BINARY_LIBRARY_UPLOAD } from './domain/libraryfiles.repository.mjs'
import { validateLibraryUploadMetadata } from '../shared/libraryFileCommandSchemas.mjs'
import { LIBRARY_FILE_MAX_BYTES, LIBRARY_FILE_STAGING_ROOT } from './runtime/library-file-config.mjs'
import { libraryDirectories } from './runtime/library-file-directories.mjs'
import { libraryReadSessionAllows } from './runtime/library-file-read-sessions.mjs'
import { setLibraryFilePreviewChangeListener } from './runtime/library-file-jobs.mjs'
import { validateServerCommandPayload } from './runtime/command-payload-validation.mjs'
import { createAccessCommands } from './domain/access.mjs'
import { createClipboardCommands } from './domain/clipboard.mjs'
import { createClipboardCollectorCommands } from './domain/clipboardcollector.mjs'
import { createClipboardHelperReleaseService } from './runtime/clipboard-helper-release.mjs'
import { createPreviewExtensionDownloadService } from './runtime/preview-extension-download.mjs'
import { createImportsCommands } from './domain/imports.mjs'
import { createMaterialsCommands } from './domain/materials.mjs'
import { createQuotesCommands } from './domain/quotes.mjs'
import { createBackgroundsCommands } from './domain/backgrounds.mjs'
import { createHistoryCommands } from './domain/history.mjs'
import { createRandomCommands } from './domain/random.mjs'
import { createTagsCommands } from './domain/tags.mjs'
import { createMemoryCommands } from './domain/memory.mjs'
import { createNotificationsCommands } from './domain/notifications.mjs'
import { createBackupCommands } from './domain/backup.mjs'
import { createAnalyticsCommands } from './domain/analytics.mjs'
import { createAutomationCommands } from './domain/automation.mjs'
import { createLocalAutomationCommands } from './domain/local-automation.mjs'
import { createSmartViewsCommands } from './domain/smartviews.mjs'
import { createVersionsCommands } from './domain/versions.mjs'
import { createReleaseCommands } from './domain/releases.mjs'
import { createReadingCommands } from './domain/reading.mjs'
import { createPersonalKnowledgeCommands } from './domain/personal-knowledge.mjs'
import { createSourcesCommands } from './domain/sources.mjs'
import { createLearningCommands } from './domain/learning.mjs'
import { createReliableRandomCommands } from './domain/reliable-random.mjs'
import { createCompetitionCommands } from './domain/competition.mjs'
import { createFeedbackCommands } from './domain/feedback.mjs'
import { createRelationsCommands } from './domain/relations.mjs'
import { createWorkflowsCommands } from './domain/workflows.mjs'
import { createActionCounterCommands } from './domain/action-counters.mjs'
import { createTimerCommands } from './domain/timers.mjs'
import { GRAPH_PROJECTION_POLL_MS, neo4jGraphEnabled } from './graph/config.mjs'
import { enqueueGraphRebuildIfNeeded, runGraphProjectionOnce } from './graph/graph-projector.mjs'
import { closeGraphDriver } from './graph/neo4j-client.mjs'
import {
  AUTOMATION_POLL_MS,
  AUTOMATION_IDLE_MAX_POLL_MS,
  CHANGE_EVENTS_ENABLED,
  CHANGE_EVENTS_HEARTBEAT_MS,
  CHANGE_EVENTS_MAX_CLIENTS,
  CHANGE_EVENTS_REPLAY_LIMIT,
  CHANGE_EVENTS_SHARED_ENABLED,
  CHANGE_EVENTS_SHARED_IDLE_MAX_POLL_MS,
  CHANGE_EVENTS_SHARED_POLL_MS,
  CHANGE_EVENTS_SHARED_RETENTION_DAYS,
  HOST,
  HTTP_HEADERS_TIMEOUT_MS,
  HTTP_KEEP_ALIVE_TIMEOUT_MS,
  HTTP_REQUEST_TIMEOUT_MS,
  IMPORT_QUEUE_POLL_MS,
  LOCAL_DESKTOP,
  MAX_PERFORMANCE_METRICS_BODY_BYTES,
  MAX_ZIP_RESTORE_BYTES,
  PORT,
  PUBLIC_ORIGIN,
  RELEASE_UPDATE_POLL_MS,
  SECURITY_HEADERS,
  WEBHOOK_DELIVERY_POLL_MS,
  WEBHOOK_DELIVERY_IDLE_MAX_POLL_MS,
  distDir,
  projectRoot,
  restoreStagingDir,
} from './runtime/config.mjs'
import {
  PUBLIC_COMMANDS,
  accessTokenAllowsCommand,
  accessTokenHasScope,
  accessReadOnly,
  accessClientKey,
  assertCommandWritable,
  consumeGeneratedAccessPassword,
  desktopServiceProof,
  getAccessConfig,
  initializeAccessConfig,
  logAccess,
  logAudit,
  logError,
  requestAccessToken,
  requestId,
  requestIpAllowed,
  requestOriginAllowed,
  responseCorsOrigin,
  setAccessCookie,
} from './runtime/access.mjs'
import {
  actorLabel,
  appData,
  cleanupExpiredImportStaging,
  createBackupZipFile,
  createServerCommandContext,
  errorMessage,
  notifyOpsAlerts,
  opsStatus,
  publicHealthStatus,
  repairMissingImportMaterialAssetsOnce,
  restoreBackupZipFile,
  runImportQueueOnce,
  withConfiguredConn,
  withConfiguredReadConn,
  writeBackupStatus,
  writeRestoreOperationJournal,
} from './runtime/core.mjs'
import { strictDependencyContext } from './runtime/dependency-context.mjs'
import { assertCurrentFrontendBuild } from './runtime/build-identity.mjs'
import { lanUrls, readJsonBody, readRawBodyPartsToFiles, readRawBodyToFile, sendFile, sendJson, serveStatic } from './runtime/http.mjs'
import { recordPerformancePayload } from './runtime/performance.mjs'
import { runAutomationSchedulerOnce } from './runtime/automation-scheduler.mjs'
import { refreshReleaseCenterIfDue } from './runtime/release-center.mjs'
import { createChangeEventBroker, requestChangeClientId } from './runtime/change-events.mjs'
import { createSharedChangeEventStore } from './runtime/shared-change-events.mjs'
import { enqueueOpenWebhookAfterCommit, runWebhookDeliveryOnce } from './runtime/webhook-delivery.mjs'
import { applyMemoryNotificationAction } from './runtime/memory-notifications.mjs'
import { invalidateMemoryDataCache, migrateLegacyMemoryPlans } from './runtime/memory-helpers.mjs'
import { recordProductAnalyticsCommand } from './runtime/product-analytics.mjs'
import {
  invalidationResponse,
  requestedCommandResponseMode,
  withCommandResponseMode,
} from './runtime/command-response-mode.mjs'
import { publicHttpError } from './utils/errors.mjs'
import { CLIPBOARD_COLLECTOR_PUBLIC_COMMANDS, assertClipboardCollectorCommandWritable, createClipboardCollectorRateLimiter } from './runtime/clipboard-collector.mjs'
import { maintenanceBarrier } from './runtime/maintenance-barrier.mjs'
import { inspectBackupZipFile } from './runtime/backup-zip.mjs'
import { clearRandomCandidateCache } from './runtime/random-candidate-cache.mjs'
import { BINARY_IMPORT_FILES } from './runtime/import-binary.mjs'
import { IMPORT_BINARY_BATCH_MAX_BYTES, parseImportBinaryBatch, stageImportBinaryBatch } from './runtime/import-binary-batch.mjs'
import { importStorageStatus } from './runtime/import-staging.mjs'
import { SEARCH_CONFIG } from './search/config.mjs'
import { markSearchIndexDirty, resetSearchIndexConnection, runSearchIndexOnce } from './search/indexer.mjs'
import { closeSearchModels } from './search/model-providers.mjs'
import { snapshotDatabaseRequestMetrics, withDatabaseRequestMetrics } from './db/request-metrics.mjs'

const EXCLUSIVE_COMMANDS = new Set(['initialize_database', 'restore_backup', 'restore_managed_backup'])
// 开发页面由 Vite 提供；API 服务无需 dist，也不能回退到旧版静态页面。
const apiOnly = process.argv.includes('--api-only')
let zipRestoreInFlight = false
const clipboardCollectorRateLimiter = createClipboardCollectorRateLimiter()
const clipboardHelperRelease = createClipboardHelperReleaseService()
const previewExtensionDownload = createPreviewExtensionDownloadService()

function shouldInvalidateMemoryDataCache(name, result) {
  if (name === 'save_app_settings') return result?.memorySettingsChanged === true
  return /(?:memory|history|restore|initialize)/.test(name)
}

function mergeCommandDomains(domains) {
  const merged = {}
  for (const [domain, domainCommands] of Object.entries(domains)) {
    for (const [name, handler] of Object.entries(domainCommands)) {
      if (Object.hasOwn(merged, name)) throw new Error(`命令重复注册：${domain}.${name}`)
      merged[name] = handler
    }
  }
  return merged
}

function withChangeNotifications(commandTable, changeEvents) {
  return Object.fromEntries(Object.entries(commandTable).map(([name, handler]) => [
    name,
    async (payload, req) => {
      const startedAt = Date.now()
      // 批量/流式端点可能在同一 HTTP 请求内调用多次命令，整请求指标仅在访问日志记录。
      const commandMetrics = () => req?.url?.split('?')[0] === `/api/${name}`
        ? snapshotDatabaseRequestMetrics() : undefined
      try {
        const resumeSharedEvents = name === 'initialize_database' ? await sharedChangeEvents?.suspend() : null
        let result
        try {
          result = await handler(payload, req)
        } finally {
          resumeSharedEvents?.()
        }
        if (shouldInvalidateMemoryDataCache(name, result)) invalidateMemoryDataCache()
        // 中文注释：后台导入按批次提交，但资源只在整个队列轮次结束后广播一次，避免客户端重复重载同一份首屏数据。
        const queueImportCommit = name === 'commit_import_session' && Boolean(payload?._queueWorkerId)
        const change = queueImportCommit ? null : changeEvents.publishCommand(name, payload, result, req)
        void recordProductAnalyticsCommand({
          command: name,
          database: commandMetrics(),
          durationMs: Date.now() - startedAt,
          outcome: 'ok',
          payload,
          req,
          result,
        }).catch(() => undefined)
        if (/^(?:cancel|create|enqueue|pause|retry|resume|stage|update|upsert)_import/.test(name)) wakeImportQueue()
        return invalidationResponse(result, change)
      } catch (error) {
        void recordProductAnalyticsCommand({
          command: name,
          database: commandMetrics(),
          durationMs: Date.now() - startedAt,
          outcome: 'error',
          payload,
          req,
          result: null,
        }).catch(() => undefined)
        throw error
      }
    },
  ]))
}

function requestHeaderAccessToken(req) {
  const header = req.headers['x-access-token']
  return `${Array.isArray(header) ? header[0] : header ?? ''}`
}

function requireScopedAccess(req, res, command) {
  if (!getAccessConfig()?.required) return true
  if (accessTokenAllowsCommand(requestAccessToken(req), command, req)) return true
  sendJson(res, 401, { error: '请先输入手机访问密码' })
  return false
}

const commandContext = strictDependencyContext(createServerCommandContext())
let sharedChangeEvents = null
let automationTimer = null
let webhookDeliveryTimer = null
let searchIndexTimer = null
const changeEvents = createChangeEventBroker({
  heartbeatMs: CHANGE_EVENTS_HEARTBEAT_MS,
  replayLimit: CHANGE_EVENTS_REPLAY_LIMIT,
  maxClients: CHANGE_EVENTS_MAX_CLIENTS,
  onPublish: (resources) => {
    if (resources.some((resource) => ['materials', 'settings', 'smart-views', 'material-graph'].includes(resource.name))) {
      clearRandomCandidateCache()
    }
    if (resources.some((resource) => ['automation', 'imports'].includes(resource.name))) automationTimer?.wake()
    if (resources.length) webhookDeliveryTimer?.wake()
    if (resources.some((resource) => ['materials', 'quotes', 'history'].includes(resource.name))) {
      markSearchIndexDirty()
      searchIndexTimer?.wake()
    }
  },
  onPersist: (event) => sharedChangeEvents?.persist(event),
})
sharedChangeEvents = CHANGE_EVENTS_SHARED_ENABLED
  ? createSharedChangeEventStore({
      instanceId: changeEvents.instanceId,
      onEvent: (event) => changeEvents.publishExternal(event),
      pollMs: CHANGE_EVENTS_SHARED_POLL_MS,
      idleMaxPollMs: CHANGE_EVENTS_SHARED_IDLE_MAX_POLL_MS,
      retentionDays: CHANGE_EVENTS_SHARED_RETENTION_DAYS,
      withConnection: withConfiguredConn,
      withReadConnection: withConfiguredReadConn,
    })
  : null
sharedChangeEvents?.start()
setLibraryFilePreviewChangeListener(() => changeEvents.publishCommand('library_file_preview_ready'))

// Browser 后端按业务域组合命令，路由层仍只依赖扁平 commands 表。
const commands = mergeCommandDomains({
  actionCounters: createActionCounterCommands(commandContext),
  access: createAccessCommands(commandContext),
  clipboard: createClipboardCommands(commandContext),
  clipboardCollector: createClipboardCollectorCommands(commandContext),
  imports: createImportsCommands(commandContext),
  materials: createMaterialsCommands(commandContext),
  files: createLibraryFilesCommands(commandContext),
  quotes: createQuotesCommands(commandContext),
  backgrounds: createBackgroundsCommands(commandContext),
  history: createHistoryCommands(commandContext),
  random: createRandomCommands(commandContext),
  tags: createTagsCommands(commandContext),
  memory: createMemoryCommands(commandContext),
  notifications: createNotificationsCommands(commandContext),
  backup: createBackupCommands(commandContext),
  analytics: createAnalyticsCommands(commandContext),
  automation: createAutomationCommands(commandContext),
  localAutomation: createLocalAutomationCommands(commandContext),
  smartViews: createSmartViewsCommands(commandContext),
  versions: createVersionsCommands(commandContext),
  releases: createReleaseCommands(commandContext),
  reading: createReadingCommands(commandContext),
  sources: createSourcesCommands(commandContext),
  personalKnowledge: createPersonalKnowledgeCommands(commandContext),
  learning: createLearningCommands(commandContext),
  competition: createCompetitionCommands(commandContext),
  reliableRandom: createReliableRandomCommands(commandContext),
  feedback: createFeedbackCommands(commandContext),
  relations: createRelationsCommands(commandContext),
  workflows: createWorkflowsCommands(commandContext),
  timers: createTimerCommands(commandContext),
})
const notifyingCommands = withChangeNotifications(commands, changeEvents)

// 每个 HTTP 请求独立采样；池复用与并行查询继续沿用同一个 requestId。
const server = http.createServer((req, res) => {
  const requestIdValue = requestId(req)
  return withDatabaseRequestMetrics(requestIdValue, () => handleRequest(req, res, requestIdValue))
})

async function handleRequest(req, res, requestIdValue) {
  const startedAtMs = Date.now()
  res.requestId = requestIdValue
  logAccess(req, res, requestIdValue, startedAtMs)
  let url
  try {
    url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
  } catch (error) {
    logError(error, req, requestIdValue)
    sendJson(res, 400, { error: errorMessage(error) })
    return
  }
  const isBookmarkSave = url.pathname === '/api/bookmark_save'
  // 中文注释：记录当前请求对应的命令名；命令处理抛错时据此把失败也写入审计流水（见 catch 分支）。
  let auditedCommand = ''
  res.corsOrigin = responseCorsOrigin(req)
  res.requestAcceptEncoding = req.headers['accept-encoding']
  res.skipDynamicCompression = /^(?:::ffff:)?127\.|^::1$/.test(`${req.socket.remoteAddress ?? ''}`)
  const enqueueCommittedWebhook = (command, payload) => enqueueOpenWebhookAfterCommit(command, payload, {
    onError: (error) => logError(error, req, requestIdValue),
  })

  if (req.method === 'OPTIONS') {
    if (!requestIpAllowed(req)) {
      sendJson(res, 403, { error: '访问 IP 不允许' })
      return
    }
    if (isBookmarkSave && req.headers.origin) {
      res.corsOrigin = req.headers.origin
    }
    sendJson(res, 204, null)
    return
  }

  try {
    // 安全边界（仅 bookmark_save）：仅当请求携带作用域为 bookmark_save 的有效访问令牌时，
    // 才把请求 Origin 反射为允许的 CORS 来源。这是书签跨源保存的有意取舍——
    // 第三方站点只有在用户已认证且令牌暴露给该源时才能读取响应；其余命令一律走同源校验。
    const bookmarkToken = isBookmarkSave ? requestHeaderAccessToken(req) : ''
    const bookmarkOriginAllowed =
      req.method === 'POST' &&
      Boolean(bookmarkToken) &&
      accessTokenHasScope(bookmarkToken, 'bookmarklet', req) &&
      accessTokenAllowsCommand(bookmarkToken, 'bookmark_save', req)
    if (bookmarkOriginAllowed && req.headers.origin) {
      res.corsOrigin = req.headers.origin
    }
    if (!bookmarkOriginAllowed && !requestOriginAllowed(req)) {
      sendJson(res, 403, { error: '请求来源不允许' })
      return
    }
    if (!requestIpAllowed(req)) {
      sendJson(res, 403, { error: '访问 IP 不允许' })
      return
    }

    if (await clipboardHelperRelease.serve(req, res, url, requireScopedAccess)) return
    if (await previewExtensionDownload.serve(req, res, url, requireScopedAccess)) return

    if ((req.method === 'GET' || req.method === 'HEAD') && url.pathname.startsWith('/api/library-files/')) {
      if (!libraryTicketAllowsRequest(url) && !await libraryReadSessionAllows(url, withConfiguredReadConn) && !requireScopedAccess(req, res, 'get_library_file')) return
      if (await maintenanceBarrier.runShared(() => serveLibraryFile(req, res, url, {
        withConfiguredConn: withConfiguredReadConn, sendJson, securityHeaders: SECURITY_HEADERS,
      }))) return
      sendJson(res, 404, { error: '文件资源地址不存在' })
      return
    }

    if ((req.method === 'GET' || req.method === 'HEAD') && url.pathname.startsWith('/api/media/')) {
      if (!requireScopedAccess(req, res, 'serve_media_asset')) return
      if (await maintenanceBarrier.runShared(
        () => serveMediaAsset(req, res, url, { withConfiguredConn: withConfiguredReadConn, sendJson, securityHeaders: SECURITY_HEADERS }),
      )) return
      sendJson(res, 404, { error: '媒体资源地址不存在' })
      return
    }

    if (url.pathname === '/api/events' && req.method === 'GET') {
      if (!CHANGE_EVENTS_ENABLED) {
        sendJson(res, 404, { error: '实时变更通知未启用' })
        return
      }
      if (!requireScopedAccess(req, res, 'load_app_data')) return
      if (!changeEvents.subscribe(req, res, {
        corsOrigin: res.corsOrigin,
        securityHeaders: SECURITY_HEADERS,
      })) {
        sendJson(res, 503, { error: '实时变更连接数已达上限' })
      }
      return
    }

    if (url.pathname === '/api/health' && req.method === 'GET') {
      const proof = desktopServiceProof(url.searchParams.get('challenge'))
      const status = await publicHealthStatus()
      // 未登录探活只暴露是否可用。磁盘、迁移和备份细节留在已登录的 ops_status。
      sendJson(res, 200, {
        ok: status.ok,
        service: status.service,
        time: status.time,
        ...(proof ? { desktopProof: proof } : {}),
      })
      return
    }

    if (url.pathname === '/api/performance_metrics' && req.method === 'POST') {
      if (!requireScopedAccess(req, res, 'performance_metrics')) return
      const result = await recordPerformancePayload(await readJsonBody(req, MAX_PERFORMANCE_METRICS_BODY_BYTES, res))
      sendJson(res, 202, result)
      return
    }

    if (url.pathname === '/api/ops_status' && req.method === 'GET') {
      if (!requireScopedAccess(req, res, 'ops_status')) return
      const status = await maintenanceBarrier.runShared(opsStatus)
      sendJson(res, 200, status)
      return
    }

    if (url.pathname === '/api/memory_notification_action' && req.method === 'POST') {
      const payload = await readJsonBody(req, 4096, res)
      const result = await maintenanceBarrier.runShared(
        () => withConfiguredConn((conn) => applyMemoryNotificationAction(conn, payload)),
      )
      logAudit(req, 'memory_notification_action', requestIdValue)
      changeEvents.publish({ command: 'memory_notification_action', resources: ['memory', 'settings', 'notifications'] })
      sendJson(res, 200, result)
      return
    }

    if (url.pathname === '/api/download_backup_zip' && (req.method === 'POST' || req.method === 'GET')) {
      // GET 会在跨站导航时带上 SameSite=Lax Cookie。只接受 POST，避免被链接触发整库备份。
      if (req.method !== 'POST') {
        sendJson(res, 405, { error: '备份下载需要 POST' })
        return
      }
      if (!requireScopedAccess(req, res, 'download_backup_zip')) return
      auditedCommand = 'download_backup_zip'
      const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), 'random-token-download-'))
      const archivePath = path.join(temporaryDirectory, 'backup.zip')
      const controller = new AbortController()
      const cancelBackup = () => controller.abort(new Error('备份下载已取消'))
      res.once('close', cancelBackup)
      if (res.destroyed) cancelBackup()
      try {
        const backup = await maintenanceBarrier.runShared(async () => {
          const created = await createBackupZipFile(withConfiguredConn, archivePath, { signal: controller.signal })
          await writeBackupStatus({
            kind: 'zip',
            successfulAt: new Date().toISOString(),
            assetBytes: created.assetBytes,
            warningCount: created.warningCount,
          })
          logAudit(req, 'download_backup_zip', requestIdValue)
          changeEvents.publish({
            command: 'download_backup_zip',
            sourceClientId: requestChangeClientId(req),
            resources: ['backups'],
          })
          await enqueueCommittedWebhook('download_backup_zip', {
            actor: actorLabel(req),
            command: 'download_backup_zip',
            requestId: requestIdValue,
          })
          return created
        })
        const fileName = `random-token-backup-${new Date().toISOString().slice(0, 10)}.zip`
        await sendFile(res, 200, archivePath, {
          'content-type': 'application/zip',
          'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
          'cache-control': 'no-store',
          'x-backup-asset-bytes': String(backup.assetBytes),
          'x-backup-warning-count': String(backup.warningCount),
        })
      } finally {
        res.off('close', cancelBackup)
        await rm(temporaryDirectory, { recursive: true, force: true })
      }
      return
    }

    if (url.pathname === '/api/restore_backup_zip' && req.method === 'POST') {
      if (!requireScopedAccess(req, res, 'restore_backup_zip')) return
      if (accessReadOnly()) {
        sendJson(res, 403, { error: '当前处于只读访问模式，恢复备份已被禁用' })
        return
      }
      auditedCommand = 'restore_backup_zip'
      if (zipRestoreInFlight) {
        sendJson(res, 409, { error: '已有备份恢复正在进行，请稍后重试' })
        return
      }
      zipRestoreInFlight = true
      let temporaryDirectory = ''
      try {
        await mkdir(restoreStagingDir, { recursive: true })
        temporaryDirectory = await mkdtemp(path.join(restoreStagingDir, 'restore-'))
        const archivePath = path.join(temporaryDirectory, 'restore.zip')
        await readRawBodyToFile(req, MAX_ZIP_RESTORE_BYTES, archivePath)
        // 中文注释：先在维护窗口外逐项完成 ZIP、CRC、大小和 manifest 校验，不把整包复制进内存。
        await inspectBackupZipFile(archivePath)
        const result = await maintenanceBarrier.runExclusive(() => withConfiguredConn(async (conn) => {
          const restored = await restoreBackupZipFile(conn, archivePath, {
            afterRestore: ({ backup }) => writeRestoreOperationJournal(conn, {
              actorLabel: actorLabel(req), backup, source: 'zip',
            }),
          })
          await resetSearchIndexConnection(conn, SEARCH_CONFIG)
          return {
            message: '完整备份已恢复',
            data: await appData(restored.defaultGroupId),
          }
        }))
        // 中文注释：备份恢复是高风险写操作，此前成功也没有审计流水，这里与其他写命令对齐。
        logAudit(req, 'restore_backup_zip', requestIdValue)
        changeEvents.publish({
          command: 'restore_backup_zip',
          sourceClientId: requestChangeClientId(req),
          resources: [
            'access', 'analytics', 'automation', 'backgrounds', 'backups', 'config-templates',
            'history', 'imports', 'materials', 'memory', 'operations', 'quotes', 'random-stats',
            'settings', 'tags', 'notifications', 'files',
          ],
        })
        sendJson(res, 200, result)
      } finally {
        zipRestoreInFlight = false
        if (temporaryDirectory) await rm(temporaryDirectory, { recursive: true, force: true })
      }
      return
    }

    if (url.pathname === '/api/library-files/upload' && req.method === 'POST') {
      if (!requireScopedAccess(req, res, 'upload_library_file')) return
      assertCommandWritable('upload_library_file', req, requestAccessToken(req))
      auditedCommand = 'upload_library_file'
      const metadata = validateLibraryUploadMetadata(Object.fromEntries(url.searchParams))
      const directoryHeader = req.headers['x-file-directories']
      if (directoryHeader) {
        if (directoryHeader.length > 4096 || /[^\x20-\x7e]/.test(directoryHeader)) throw new Error('目录头仅支持 4KiB ASCII 编码；请使用目录更新接口保存完整目录')
        try { metadata.directories = JSON.parse(directoryHeader.startsWith('[') ? directoryHeader : decodeURIComponent(directoryHeader)) } catch { throw new Error('文件目录元数据无效') }
      }
      metadata.directories = libraryDirectories(metadata.directories || [], [metadata.relativePath])
      const declaredSize = url.searchParams.has('size') ? Number(url.searchParams.get('size'))
        : req.headers['content-length'] === undefined ? null : Number(req.headers['content-length'])
      const bodyLength = req.headers['content-length'] === undefined ? null : Number(req.headers['content-length'])
      if (declaredSize !== null && bodyLength !== null && declaredSize !== bodyLength) throw new Error('上传声明长度与请求长度不一致')
      const releaseCapacity = await reserveLibraryUpload(declaredSize === null ? LIBRARY_FILE_MAX_BYTES : declaredSize, withConfiguredConn)
      let directory
      try {
        await mkdir(LIBRARY_FILE_STAGING_ROOT, { recursive: true })
        directory = await mkdtemp(path.join(LIBRARY_FILE_STAGING_ROOT, 'upload-'))
        const temporaryPath = path.join(directory, 'original.bin')
        const actualSize = await readRawBodyToFile(req, declaredSize ?? LIBRARY_FILE_MAX_BYTES, temporaryPath)
        if (declaredSize !== null && actualSize !== declaredSize) throw new Error('上传文件长度不一致')
        const result = await maintenanceBarrier.runShared(() => withCommandResponseMode(
          requestedCommandResponseMode(req),
          () => notifyingCommands.upload_library_file({ ...metadata, [BINARY_LIBRARY_UPLOAD]: temporaryPath }, req),
        ))
        logAudit(req, 'upload_library_file', requestIdValue)
        await enqueueCommittedWebhook('upload_library_file', { actor: actorLabel(req), command: 'upload_library_file', requestId: requestIdValue })
        sendJson(res, 200, result)
      } finally {
        releaseCapacity()
        if (directory) await rm(directory, { recursive: true, force: true })
      }
      return
    }

    if (url.pathname === '/api/stage_import_item_assets_binary' && req.method === 'POST') {
      if (!requireScopedAccess(req, res, 'stage_import_item_asset')) return
      const accessToken = requestAccessToken(req)
      assertCommandWritable('stage_import_item_asset', req, accessToken)
      auditedCommand = 'stage_import_item_asset'
      const header = req.headers['x-import-batch']
      const { items } = parseImportBinaryBatch(Array.isArray(header) ? header[0] : header)
      const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), 'random-token-import-batch-'))
      try {
        const parts = []
        for (const [index, item] of items.entries()) {
          const filePath = path.join(temporaryDirectory, `${index}-asset.bin`)
          const thumbnailFilePath = item.thumbnailSize ? path.join(temporaryDirectory, `${index}-thumb.bin`) : ''
          item.files = { filePath, thumbnailFilePath }
          parts.push({ filePath, size: item.fileSize })
          if (thumbnailFilePath) parts.push({ filePath: thumbnailFilePath, size: item.thumbnailSize })
        }
        await readRawBodyPartsToFiles(req, parts, IMPORT_BINARY_BATCH_MAX_BYTES)
        const result = await maintenanceBarrier.runShared(() => stageImportBinaryBatch(items, {
          importStorageStatus,
          isCancelled: () => res.destroyed,
          stage: (payload) => withCommandResponseMode(requestedCommandResponseMode(req),
            () => notifyingCommands.stage_import_item_asset(payload, req)),
        }))
        for (const item of result.results.filter((entry) => entry.ok)) {
          logAudit(req, 'stage_import_item_asset', requestIdValue)
          await enqueueCommittedWebhook('stage_import_item_asset', {
            actor: actorLabel(req, item), command: 'stage_import_item_asset', requestId: requestIdValue,
          })
        }
        sendJson(res, 200, result)
      } finally {
        await rm(temporaryDirectory, { recursive: true, force: true })
      }
      return
    }

    if (url.pathname === '/api/stage_import_item_asset_binary' && req.method === 'POST') {
      if (!requireScopedAccess(req, res, 'stage_import_item_asset')) return
      const accessToken = requestAccessToken(req)
      assertCommandWritable('stage_import_item_asset', req, accessToken)
      auditedCommand = 'stage_import_item_asset'
      const header = (name) => {
        const value = req.headers[name]
        return `${Array.isArray(value) ? value[0] : value ?? ''}`
      }
      const decodeHeader = (name, maxLength) => {
        let value
        try { value = decodeURIComponent(header(name)) } catch { throw new Error('二进制导入元数据无效') }
        value = value.trim()
        if (!value || value.length > maxLength) throw new Error('二进制导入元数据无效')
        return value
      }
      const sessionId = Number(header('x-import-session-id'))
      const assetIndex = Number(header('x-import-asset-index'))
      const fileSize = Number(header('x-import-file-size'))
      const thumbnailSize = Number(header('x-import-thumbnail-size') || 0)
      if (!Number.isSafeInteger(sessionId) || sessionId <= 0 || !Number.isSafeInteger(assetIndex) || assetIndex < 0) {
        throw new Error('导入明细不存在')
      }
      if (!Number.isSafeInteger(fileSize) || fileSize <= 0 || fileSize > MAX_IMAGE_BYTES) throw new Error('图片大小无效')
      if (!Number.isSafeInteger(thumbnailSize) || thumbnailSize < 0 || thumbnailSize > MAX_THUMBNAIL_BYTES) {
        throw new Error('缩略图大小无效')
      }
      const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), 'random-token-import-'))
      const filePath = path.join(temporaryDirectory, 'asset.bin')
      const thumbnailFilePath = thumbnailSize ? path.join(temporaryDirectory, 'thumbnail.bin') : ''
      try {
        await readRawBodyPartsToFiles(req, [
          { filePath, size: fileSize },
          ...(thumbnailSize ? [{ filePath: thumbnailFilePath, size: thumbnailSize }] : []),
        ], MAX_IMAGE_BYTES + MAX_THUMBNAIL_BYTES)
        const payload = {
          sessionId,
          clientItemId: decodeHeader('x-import-client-item-id', 120),
          assetIndex,
          fileName: decodeHeader('x-import-file-name', 240),
          mimeType: header('x-import-mime-type').trim().slice(0, 120),
          thumbnailMimeType: header('x-import-thumbnail-mime-type').trim().slice(0, 120) || undefined,
          [BINARY_IMPORT_FILES]: { filePath, thumbnailFilePath },
        }
        const result = await maintenanceBarrier.runShared(() => withCommandResponseMode(
          requestedCommandResponseMode(req),
          () => notifyingCommands.stage_import_item_asset(payload, req),
        ))
        logAudit(req, 'stage_import_item_asset', requestIdValue)
        await enqueueCommittedWebhook('stage_import_item_asset', {
          actor: actorLabel(req, payload),
          command: 'stage_import_item_asset',
          requestId: requestIdValue,
        })
        sendJson(res, 200, result)
      } finally {
        await rm(temporaryDirectory, { recursive: true, force: true })
      }
      return
    }

    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      const command = decodeURIComponent(url.pathname.slice('/api/'.length))
      const handler = notifyingCommands[command]
      if (!handler) {
        sendJson(res, 404, { error: `未知接口：${command}` })
        return
      }
      auditedCommand = command
      if (CLIPBOARD_COLLECTOR_PUBLIC_COMMANDS.has(command)) {
        clipboardCollectorRateLimiter.check(command, accessClientKey(req))
        assertClipboardCollectorCommandWritable(command, accessReadOnly())
      }
      const accessToken = bookmarkToken || requestAccessToken(req)
      if (
        getAccessConfig()?.required &&
        !PUBLIC_COMMANDS.has(command) &&
        !accessTokenAllowsCommand(accessToken, command, req)
      ) {
        sendJson(res, 401, { error: '请先输入手机访问密码' })
        return
      }
      assertCommandWritable(command, req, accessToken)

      const payload = await validateServerCommandPayload(command, await readJsonBody(req, undefined, res))
      const executeCommand = async () => {
        const controller = ['global_search', 'create_backup', 'export_memory_reviews'].includes(command) ? new AbortController() : null
        const cancelSearch = () => { if (!res.writableEnded) controller?.abort(new Error('请求已取消')) }
        if (controller) {
          req.searchSignal = controller.signal
          req.operationSignal = controller.signal
          res.once('close', cancelSearch)
          if (res.destroyed && !res.writableEnded) cancelSearch()
        }
        let result
        try {
          result = await withCommandResponseMode(requestedCommandResponseMode(req), () => handler(payload, req))
        } finally {
          if (controller) res.off('close', cancelSearch)
        }
        if (command === 'verify_access' && result?.token) {
          setAccessCookie(res, result.token, req)
        }
        logAudit(req, command, requestIdValue)
        await enqueueCommittedWebhook(command, {
          actor: actorLabel(req, payload),
          command,
          requestId: requestIdValue,
        })
        return result
      }
      const result = EXCLUSIVE_COMMANDS.has(command)
        ? await maintenanceBarrier.runExclusive(executeCommand)
        : await maintenanceBarrier.runShared(executeCommand)
      sendJson(res, 200, result)
      return
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      if (apiOnly) {
        sendJson(res, 404, { error: '开发页面请访问 Vite 服务地址' })
        return
      }
      await serveStatic(req, res)
      return
    }

    sendJson(res, 405, { error: '不支持的请求方式' })
  } catch (error) {
    const responseError = publicHttpError(error)
    logError(error, req, requestIdValue)
    // 中文注释：失败的写操作同样计入审计流水（status=error），过滤规则与成功路径一致；
    // 鉴权/只读拦截发生在命令定位之前，不产生审计条目，由访问日志与失败计数覆盖。
    if (auditedCommand) {
      logAudit(req, auditedCommand, requestIdValue, {
        status: 'error',
        error: errorMessage(error),
        httpStatus: responseError.statusCode,
      })
    }
    sendJson(res, responseError.statusCode, {
      error: responseError.message,
      ...(responseError.code ? { code: responseError.code } : {}),
      ...(responseError.details ? { details: responseError.details } : {}),
    })
  }
}

// 中文注释：显式限制慢请求占用；恢复上传保留可配置的较长窗口，空闲连接则尽快释放。
server.headersTimeout = Math.min(HTTP_HEADERS_TIMEOUT_MS, HTTP_REQUEST_TIMEOUT_MS)
server.requestTimeout = HTTP_REQUEST_TIMEOUT_MS
server.keepAliveTimeout = HTTP_KEEP_ALIVE_TIMEOUT_MS

function runBackgroundTask(label, task) {
  return Promise.resolve()
    .then(() => maintenanceBarrier.runShared(task, { skipIfBusy: true }))
    .catch((error) => {
      console.error(`[${label}] ${errorMessage(error)}`)
      return false
    })
}

function createAdaptiveBackgroundTask(label, task, pollMs, idleMaxPollMs) {
  const baseDelay = Math.max(250, Number(pollMs) || 1000)
  const maxDelay = Math.max(baseDelay, Number(idleMaxPollMs) || baseDelay)
  let delay = baseDelay
  let timer = null
  let closed = false
  const schedule = (waitMs) => {
    if (closed) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(async () => {
      timer = null
      const changed = await runBackgroundTask(label, task)
      delay = changed ? baseDelay : Math.min(maxDelay, delay * 2)
      schedule(delay)
    }, Math.max(0, waitMs))
    timer.unref?.()
  }
  schedule(0)
  return {
    close() {
      closed = true
      if (timer) clearTimeout(timer)
      timer = null
    },
    wake() {
      delay = baseDelay
      schedule(0)
    },
  }
}

server.on('clientError', (_error, socket) => {
  if (!socket.writable) return
  socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n')
})

server.on('error', (error) => {
  console.error(`[server] ${errorMessage(error)}`)
  process.exit(1)
})

const resetGeneratedAccess = process.argv.includes('--reset-access')
if (!LOCAL_DESKTOP && !apiOnly) {
  await assertCurrentFrontendBuild({ projectRoot, distDir })
}
await initializeAccessConfig({
  // 非交互环境必须显式配置密码，避免生成一个无人能看到的凭据。
  allowGeneratedPassword: Boolean(process.stdout.isTTY) || resetGeneratedAccess,
  resetGenerated: resetGeneratedAccess,
})
if (resetGeneratedAccess) {
  const generatedPassword = consumeGeneratedAccessPassword()
  console.log(`新的手机配对码：${generatedPassword}`)
  console.log('配对码不会以明文保存。请妥善记录，然后重新启动手机服务。')
  process.exit(0)
}
runBackgroundTask('import-staging-cleanup', cleanupExpiredImportStaging)
runBackgroundTask('import-repair', repairMissingImportMaterialAssetsOnce)
runBackgroundTask('memory-plan-migration', () => withConfiguredConn(migrateLegacyMemoryPlans))
async function runImportQueueCycle() {
  const changed = await maintenanceBarrier.runShared(
    () => runImportQueueOnce(notifyingCommands),
    { skipIfBusy: true },
  )
  if (changed) {
    changeEvents.publish({
      command: 'import_queue',
      resources: ['imports', 'materials', 'smart-views', 'tags'],
    })
  }
  return changed
}

let shuttingDown = false
let importQueueTimer = null
let importQueueIdleDelay = IMPORT_QUEUE_POLL_MS

function scheduleImportQueue(delayMs = importQueueIdleDelay) {
  if (shuttingDown) return
  if (importQueueTimer) clearTimeout(importQueueTimer)
  importQueueTimer = setTimeout(async () => {
    importQueueTimer = null
    try {
      const changed = await runImportQueueCycle()
      importQueueIdleDelay = changed ? 50 : Math.min(60_000, Math.max(IMPORT_QUEUE_POLL_MS, importQueueIdleDelay * 2))
    } catch (error) {
      console.error(`[import-queue] ${errorMessage(error)}`)
      importQueueIdleDelay = Math.min(60_000, Math.max(IMPORT_QUEUE_POLL_MS, importQueueIdleDelay * 2))
    }
    scheduleImportQueue(importQueueIdleDelay)
  }, Math.max(0, delayMs))
  importQueueTimer.unref?.()
}

function wakeImportQueue() {
  importQueueIdleDelay = IMPORT_QUEUE_POLL_MS
  scheduleImportQueue(0)
}

async function writeNotifyingBackupStatus(status) {
  const result = await writeBackupStatus(status)
  changeEvents.publish({ command: 'automation_backup', resources: ['backups'] })
  return result
}

async function runAutomationCycle() {
  const changed = await runAutomationSchedulerOnce(notifyingCommands, {
    createBackupZipFile,
    withConfiguredConn,
    withConfiguredReadConn,
    writeBackupStatus: writeNotifyingBackupStatus,
  })
  if (changed) changeEvents.publish({ command: 'automation_scheduler', resources: ['automation'] })
  return changed
}

scheduleImportQueue(0)
runBackgroundTask('release-update-check', refreshReleaseCenterIfDue)
if (neo4jGraphEnabled()) {
  runBackgroundTask('graph-projection-initialize', async () => {
    await enqueueGraphRebuildIfNeeded()
    await runGraphProjectionOnce()
  })
}
automationTimer = createAdaptiveBackgroundTask(
  'automation-scheduler', runAutomationCycle, AUTOMATION_POLL_MS, AUTOMATION_IDLE_MAX_POLL_MS,
)
webhookDeliveryTimer = createAdaptiveBackgroundTask(
  'webhook-delivery', runWebhookDeliveryOnce, WEBHOOK_DELIVERY_POLL_MS, WEBHOOK_DELIVERY_IDLE_MAX_POLL_MS,
)
const releaseUpdateTimer = setInterval(() => runBackgroundTask('release-update-check', refreshReleaseCenterIfDue), RELEASE_UPDATE_POLL_MS)
const opsAlertTimer = setInterval(() => runBackgroundTask('ops-alert', async () => {
  await notifyOpsAlerts(await opsStatus())
}), 5 * 60 * 1000)
searchIndexTimer = SEARCH_CONFIG.enabled
  ? createAdaptiveBackgroundTask('hybrid-search-index', () => runSearchIndexOnce(SEARCH_CONFIG, { skipUnchanged: true }), SEARCH_CONFIG.pollMs, SEARCH_CONFIG.idleMaxPollMs)
  : null
const graphProjectionTimer = neo4jGraphEnabled()
  ? createAdaptiveBackgroundTask(
      'graph-projection', runGraphProjectionOnce, GRAPH_PROJECTION_POLL_MS, Math.max(GRAPH_PROJECTION_POLL_MS, 30_000),
    )
  : null
const stagingCleanupTimer = setInterval(() => runBackgroundTask('import-staging-cleanup', cleanupExpiredImportStaging), 60 * 60 * 1000)
let parentMonitorTimer = null

function shutdown(reason, exitCode = 0) {
  if (shuttingDown) return
  shuttingDown = true
  if (importQueueTimer) clearTimeout(importQueueTimer)
  automationTimer.close()
  webhookDeliveryTimer.close()
  clearInterval(releaseUpdateTimer)
  clearInterval(opsAlertTimer)
  searchIndexTimer?.close()
  graphProjectionTimer?.close()
  clearInterval(stagingCleanupTimer)
  sharedChangeEvents?.close()
  changeEvents.close()
  void closeGraphDriver().catch((error) => console.warn(`[graph-projection] ${errorMessage(error)}`))
  void closeSearchModels().catch((error) => console.warn(`[hybrid-search] ${errorMessage(error)}`))
  if (parentMonitorTimer) clearInterval(parentMonitorTimer)
  console.log(`[server] 正在停止：${reason}`)
  const forceExitTimer = setTimeout(() => process.exit(exitCode), 3000)
  forceExitTimer.unref()
  server.close(() => process.exit(exitCode))
}

if (LOCAL_DESKTOP) {
  const parentPid = Number.parseInt(`${process.env.TAURI_PARENT_PID ?? ''}`, 10)
  if (Number.isInteger(parentPid) && parentPid > 0) {
    parentMonitorTimer = setInterval(() => {
      try {
        process.kill(parentPid, 0)
      } catch {
        shutdown('桌面主进程已退出')
      }
    }, 2000)
    parentMonitorTimer.unref()
  }
}

process.once('SIGTERM', () => shutdown('收到 SIGTERM'))
process.once('SIGINT', () => shutdown('收到 SIGINT', 130))

server.listen(PORT, HOST, () => {
  const accessConfig = getAccessConfig()
  const generatedPassword = consumeGeneratedAccessPassword()
  const address = server.address()
  const actualPort = typeof address === 'object' && address ? address.port : PORT
  if (LOCAL_DESKTOP) {
    console.log(`SHICAI_DESKTOP_READY ${JSON.stringify({ port: actualPort, protocolVersion: 1 })}`)
    console.log(`蓍蔡桌面本地服务已启动：http://127.0.0.1:${actualPort}`)
    return
  }
  if (process.env.NODE_ENV === 'production' && !`${PUBLIC_ORIGIN ?? ''}`.startsWith('https:')) {
    console.warn('[server] 生产环境未设置 https 的 PUBLIC_ORIGIN。请为公网入口配置 HTTPS 域名，不要只靠明文端口提供登录。')
  }
  console.log(apiOnly ? '蓍蔡开发 API 服务已启动' : '蓍蔡手机服务已启动')
  if (accessConfig.required) {
    if (generatedPassword) {
      console.log(`手机首次配对码：${generatedPassword}`)
      console.log('该配对码仅在本次启动显示，不会以明文保存；需要轮换时运行 npm run mobile:reset-access。')
    } else if (accessConfig.source === 'env') {
      console.log('手机访问密码来自 MOBILE_ACCESS_PASSWORD 环境变量')
    } else {
      console.log('手机访问密码已配置。如需轮换，运行 npm run mobile:reset-access。')
    }
  }
  if (apiOnly) return
  console.log('请确保手机和电脑连接同一个 Wi-Fi，然后在 iPhone Safari 打开：')
  for (const url of lanUrls(actualPort)) {
    console.log(`  ${url}`)
  }
  console.log('此服务仅建议在可信局域网内个人使用。')
})
