import http from 'node:http'
import { serveMediaAsset } from './media/assets.mjs'
import { validateCommandPayload } from '../shared/commandSchemas.mjs'
import { createAccessCommands } from './domain/access.mjs'
import { createImportsCommands } from './domain/imports.mjs'
import { createMaterialsCommands } from './domain/materials.mjs'
import { createQuotesCommands } from './domain/quotes.mjs'
import { createBackgroundsCommands } from './domain/backgrounds.mjs'
import { createHistoryCommands } from './domain/history.mjs'
import { createRandomCommands } from './domain/random.mjs'
import { createTagsCommands } from './domain/tags.mjs'
import { createMemoryCommands } from './domain/memory.mjs'
import { createBackupCommands } from './domain/backup.mjs'
import { createAnalyticsCommands } from './domain/analytics.mjs'
import {
  HOST,
  MAX_ZIP_RESTORE_BYTES,
  PORT,
  SECURITY_HEADERS,
} from './runtime/config.mjs'
import {
  PUBLIC_COMMANDS,
  accessReadOnly,
  assertCommandWritable,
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
  verifyAccessToken,
} from './runtime/access.mjs'
import {
  actorLabel,
  appData,
  cleanupExpiredImportStaging,
  createBackupZip,
  createServerCommandContext,
  errorMessage,
  notifyOpsAlerts,
  opsStatus,
  publicHealthStatus,
  repairMissingImportMaterialAssetsOnce,
  restoreBackupZip,
  runImportQueueOnce,
  withConfiguredConn,
  writeBackupStatus,
  writeRestoreOperationJournal,
} from './runtime/core.mjs'
import { lanUrls, readJsonBody, readRawBody, sendBinary, sendJson, serveStatic } from './runtime/http.mjs'
import { notifyOpenWebhook } from './runtime/open-capabilities.mjs'

// 中文注释：是什么：mergeCommandDomains 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mergeCommandDomains 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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

function requestHeaderAccessToken(req) {
  const header = req.headers['x-access-token']
  return `${Array.isArray(header) ? header[0] : header ?? ''}`
}

const commandContext = createServerCommandContext()

// Browser 后端按业务域组合命令，路由层仍只依赖扁平 commands 表。
const commands = mergeCommandDomains({
  access: createAccessCommands(commandContext),
  imports: createImportsCommands(commandContext),
  materials: createMaterialsCommands(commandContext),
  quotes: createQuotesCommands(commandContext),
  backgrounds: createBackgroundsCommands(commandContext),
  history: createHistoryCommands(commandContext),
  random: createRandomCommands(commandContext),
  tags: createTagsCommands(commandContext),
  memory: createMemoryCommands(commandContext),
  backup: createBackupCommands(commandContext),
  analytics: createAnalyticsCommands(commandContext),
})

// 中文注释：是什么：createServer 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 createServer 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
const server = http.createServer(async (req, res) => {
  const requestIdValue = requestId(req)
  const startedAtMs = Date.now()
  let url
  try {
    url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
  } catch (error) {
    logError(error, req, requestIdValue)
    sendJson(res, 400, { error: errorMessage(error) })
    return
  }
  const isBookmarkSave = url.pathname === '/api/bookmark_save'
  res.requestId = requestIdValue
  res.corsOrigin = responseCorsOrigin(req)
  logAccess(req, res, requestIdValue, startedAtMs)

  if (req.method === 'OPTIONS') {
    if (isBookmarkSave && req.headers.origin) {
      res.corsOrigin = req.headers.origin
    }
    sendJson(res, 204, null)
    return
  }

  try {
    const bookmarkToken = isBookmarkSave ? requestHeaderAccessToken(req) : ''
    const bookmarkOriginAllowed =
      req.method === 'POST' &&
      Boolean(bookmarkToken) &&
      verifyAccessToken(bookmarkToken, req)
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

    if ((req.method === 'GET' || req.method === 'HEAD') && url.pathname.startsWith('/api/media/')) {
      if (getAccessConfig()?.required && !verifyAccessToken(requestAccessToken(req), req)) {
        sendJson(res, 401, { error: '请先输入手机访问密码' })
        return
      }
      if (await serveMediaAsset(req, res, url, { withConfiguredConn, sendJson, securityHeaders: SECURITY_HEADERS })) return
    }

    if (url.pathname === '/api/health' && req.method === 'GET') {
      const status = await opsStatus()
      // 中文注释：是什么：runBackgroundTask 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runBackgroundTask 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      runBackgroundTask('ops-alert', () => notifyOpsAlerts(status))
      sendJson(res, 200, await publicHealthStatus(status))
      return
    }

    if (url.pathname === '/api/ops_status' && req.method === 'GET') {
      if (getAccessConfig()?.required && !verifyAccessToken(requestAccessToken(req), req)) {
        sendJson(res, 401, { error: '请先输入手机访问密码' })
        return
      }
      const status = await opsStatus()
      // 中文注释：是什么：runBackgroundTask 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 runBackgroundTask 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      runBackgroundTask('ops-alert', () => notifyOpsAlerts(status))
      sendJson(res, 200, status)
      return
    }

    if (url.pathname === '/api/download_backup_zip' && req.method === 'GET') {
      if (getAccessConfig()?.required && !verifyAccessToken(requestAccessToken(req), req)) {
        sendJson(res, 401, { error: '请先输入手机访问密码' })
        return
      }
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const backup = await withConfiguredConn((conn) => createBackupZip(conn))
      await writeBackupStatus({
        kind: 'zip',
        successfulAt: new Date().toISOString(),
        assetBytes: backup.assetBytes,
        warningCount: backup.warningCount,
      })
      const fileName = `random-token-backup-${new Date().toISOString().slice(0, 10)}.zip`
      sendBinary(res, 200, backup.buffer, {
        'content-type': 'application/zip',
        'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        'cache-control': 'no-store',
        'x-backup-asset-bytes': String(backup.assetBytes),
        'x-backup-warning-count': String(backup.warningCount),
      })
      return
    }

    if (url.pathname === '/api/restore_backup_zip' && req.method === 'POST') {
      if (getAccessConfig()?.required && !verifyAccessToken(requestAccessToken(req), req)) {
        sendJson(res, 401, { error: '请先输入手机访问密码' })
        return
      }
      if (accessReadOnly()) {
        sendJson(res, 403, { error: '当前处于只读访问模式，恢复备份已被禁用' })
        return
      }
      const body = await readRawBody(req, MAX_ZIP_RESTORE_BYTES)
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      const result = await withConfiguredConn(async (conn) => {
        const restored = await restoreBackupZip(conn, body)
        await writeRestoreOperationJournal(conn, { actorLabel: actorLabel(req), backup: restored.backup, source: 'zip' })
        return {
          message: '完整备份已恢复',
          data: await appData(restored.defaultGroupId),
        }
      })
      sendJson(res, 200, result)
      return
    }

    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      const command = decodeURIComponent(url.pathname.slice('/api/'.length))
      const handler = commands[command]
      if (!handler) {
        sendJson(res, 404, { error: `未知接口：${command}` })
        return
      }
      const accessToken = bookmarkToken || requestAccessToken(req)
      if (
        getAccessConfig()?.required &&
        !PUBLIC_COMMANDS.has(command) &&
        !verifyAccessToken(accessToken, req)
      ) {
        sendJson(res, 401, { error: '请先输入手机访问密码' })
        return
      }
      assertCommandWritable(command, req, accessToken)

      const payload = validateCommandPayload(command, await readJsonBody(req))
      const result = await handler(payload, req)
      if (command === 'verify_access' && result?.token) {
        setAccessCookie(res, result.token, req)
      }
      logAudit(req, command, requestIdValue)
      runBackgroundTask('open-webhook', () => notifyOpenWebhook(command, {
        actor: actorLabel(req, payload),
        command,
        requestId: requestIdValue,
      }))
      sendJson(res, 200, result)
      return
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      await serveStatic(req, res)
      return
    }

    sendJson(res, 405, { error: '不支持的请求方式' })
  } catch (error) {
    logError(error, req, requestIdValue)
    sendJson(res, error.statusCode ?? 400, { error: errorMessage(error) })
  }
})

// 中文注释：是什么：runBackgroundTask 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 runBackgroundTask 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function runBackgroundTask(label, task) {
  Promise.resolve()
    .then(task)
    // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .catch((error) => {
      console.error(`[${label}] ${errorMessage(error)}`)
    })
}

// 中文注释：是什么：on 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 on 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
server.on('clientError', (_error, socket) => {
  if (!socket.writable) return
  socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n')
})

// 中文注释：是什么：on 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 on 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
server.on('error', (error) => {
  console.error(`[server] ${errorMessage(error)}`)
  process.exit(1)
})

await initializeAccessConfig()
runBackgroundTask('import-staging-cleanup', cleanupExpiredImportStaging)
runBackgroundTask('import-repair', repairMissingImportMaterialAssetsOnce)
runBackgroundTask('import-queue', () => runImportQueueOnce(commands))
// 中文注释：是什么：setInterval 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setInterval 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
setInterval(() => runBackgroundTask('import-queue', () => runImportQueueOnce(commands)), 3000)
// 中文注释：是什么：setInterval 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setInterval 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
setInterval(() => runBackgroundTask('import-staging-cleanup', cleanupExpiredImportStaging), 60 * 60 * 1000)

// 中文注释：是什么：listen 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 listen 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
server.listen(PORT, HOST, () => {
  const accessConfig = getAccessConfig()
  console.log('蓍蔡手机服务已启动')
  if (accessConfig.required) {
    if (accessConfig.generatedPassword) {
      console.log(`本次生成的手机访问密码：${accessConfig.generatedPassword}`)
    } else if (accessConfig.source === 'env') {
      console.log('手机访问密码来自 MOBILE_ACCESS_PASSWORD 环境变量')
    } else {
      console.log('手机访问密码已配置。如需重置，可删除 server-data/access.json 后重启服务。')
    }
  }
  console.log('请确保手机和电脑连接同一个 Wi-Fi，然后在 iPhone Safari 打开：')
  for (const url of lanUrls(PORT)) {
    console.log(`  ${url}`)
  }
  console.log('此服务仅建议在可信局域网内个人使用。')
})
