import { createHash, randomBytes } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { execFile, spawn } from 'node:child_process'
import { createReadStream, createWriteStream } from 'node:fs'
import {
  chmod,
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
} from 'node:fs/promises'
import { parentPort, workerData } from 'node:worker_threads'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Transform } from 'node:stream'
import { promisify } from 'node:util'
import {
  CODE_REPOSITORY_PARSER_VERSION,
  diffCodeRepositoryManifests,
  normalizeCodeRepositoryOptions,
  parseCodeRepositoryFiles,
  repositoryFileAccepted,
} from './code-repository-parser.mjs'
import { isPrivateNetworkAddress } from './web-document.mjs'
import { isPathInside, safePathSegment } from '../utils/paths.mjs'
import { writePrivateTextFileAtomic } from '../utils/private-files.mjs'

const execFileAsync = promisify(execFile)
const PRIVATE_FILE_MODE = 0o600
const DEFAULT_MAX_FILES = 2_000
const DEFAULT_MAX_FILE_BYTES = 1024 * 1024
const DEFAULT_MAX_TOTAL_BYTES = 32 * 1024 * 1024
const DEFAULT_MAX_ARCHIVE_BYTES = 256 * 1024 * 1024
const DEFAULT_MAX_CHUNKS = 5_000
const DEFAULT_GIT_TIMEOUT_MS = 90_000

if (parentPort) {
  void snapshotCodeRepository(workerData)
    .then((result) => parentPort.postMessage({ ok: true, result }))
    .catch((error) => parentPort.postMessage({
      ok: false,
      error: {
        message: error instanceof Error ? error.message : `${error}`,
        code: error?.code ?? '',
      },
    }))
}

export async function snapshotCodeRepository(input = {}) {
  const source = `${input.source ?? ''}`.trim()
  if (!source) throw new Error('请输入 Git 仓库网址或服务器本地仓库路径')
  const ref = `${input.ref ?? ''}`.trim() || 'HEAD'
  const options = normalizeCodeRepositoryOptions(input.options)
  const limits = normalizeLimits(input.limits)
  const snapshotRootInput = `${input.snapshotRoot ?? ''}`.trim()
  if (!snapshotRootInput) throw new Error('代码仓库快照目录未配置')
  const snapshotRoot = path.resolve(snapshotRootInput)
  const temporaryRootInput = `${input.temporaryRoot ?? ''}`.trim()
  if (!temporaryRootInput) throw new Error('代码仓库临时目录未配置')
  const temporaryRoot = path.resolve(temporaryRootInput)
  const resolvedSource = await resolveRepositorySource(source, ref, input.allowedLocalRoots, input.allowedRemoteHosts)
  const sourceKey = sha256(JSON.stringify({
    kind: resolvedSource.kind,
    source: resolvedSource.identity,
    ref,
  }))
  const sourceDirectory = path.join(snapshotRoot, sourceKey)
  const workspace = path.join(temporaryRoot, `code-repository-${process.pid}-${randomBytes(6).toString('hex')}`)
  await mkdir(sourceDirectory, { recursive: true })
  await mkdir(workspace, { recursive: true })
  let pendingSnapshotDirectory = ''

  try {
    const repositoryPath = resolvedSource.kind === 'remote'
      ? await fetchRemoteRepository(resolvedSource.url, resolvedSource.curlResolve, ref, workspace, limits.gitTimeoutMs)
      : resolvedSource.path
    const commitSha = await gitText(repositoryPath, ['rev-parse', resolvedSource.kind === 'remote' ? 'FETCH_HEAD^{commit}' : `${ref}^{commit}`], limits.gitTimeoutMs)
    const optionsFingerprint = sha256(JSON.stringify({ parserVersion: CODE_REPOSITORY_PARSER_VERSION, options, limits: manifestLimits(limits) }))
    const snapshotId = `${commitSha.slice(0, 16)}-${optionsFingerprint.slice(0, 10)}`
    const snapshotDirectory = path.join(sourceDirectory, safePathSegment(snapshotId, 'snapshot'))
    const cached = await readJson(path.join(snapshotDirectory, 'result.json'))
    if (cached) return { ...cached, cached: true }

    const previousPointer = await readJson(path.join(sourceDirectory, 'latest.json'))
    const previousManifest = previousPointer?.snapshotId && previousPointer.snapshotId !== snapshotId
      ? await readJson(path.join(sourceDirectory, safePathSegment(previousPointer.snapshotId), 'manifest.json'))
      : null
    const stagingDirectory = path.join(input.snapshotStagingRoot || sourceDirectory, `.snapshot-${snapshotId}-${randomBytes(4).toString('hex')}`)
    await mkdir(stagingDirectory, { recursive: false })
    pendingSnapshotDirectory = stagingDirectory
    const archivePath = path.join(stagingDirectory, 'repository.tar.gz')
    await createRepositoryArchive(repositoryPath, commitSha, archivePath, limits)
    await chmod(archivePath, PRIVATE_FILE_MODE)

    const discovered = await listRepositoryFiles(repositoryPath, commitSha, options, limits)
    const blobs = await readGitBlobs(repositoryPath, discovered.files, limits)
    const parsed = parseCodeRepositoryFiles(blobs, options)
    const selectedChunks = parsed.chunks.slice(0, limits.maxChunks)
    const truncatedChunkCount = Math.max(0, parsed.chunks.length - selectedChunks.length)
    const capturedAt = new Date().toISOString()
    const archiveStats = await stat(archivePath)
    const archiveHash = await fileSha256(archivePath)
    const repositoryName = repositoryDisplayName(resolvedSource)
    const manifest = {
      version: 1,
      parserVersion: CODE_REPOSITORY_PARSER_VERSION,
      sourceKey,
      snapshotId,
      sourceKind: resolvedSource.kind,
      source: resolvedSource.publicSource,
      repositoryName,
      ref,
      commitSha,
      capturedAt,
      options,
      limits: manifestLimits(limits),
      files: parsed.files,
      chunks: selectedChunks.map(chunkManifest),
      artifact: {
        kind: 'git-archive',
        fileName: 'repository.tar.gz',
        fileSize: archiveStats.size,
        contentHash: archiveHash,
      },
    }
    const difference = previousManifest
      ? diffCodeRepositoryManifests(previousManifest, manifest)
      : emptyDifference()
    const chunks = selectedChunks.map((chunk) => ({
      ...chunk,
      code: undefined,
      sourceLabel: `${repositoryName}/${chunk.filePath}:${chunk.startLine}`,
      sourceMeta: {
        sourceType: 'code-repository',
        sourceLabel: `${repositoryName}/${chunk.filePath}:${chunk.startLine}`,
        repositoryName,
        repositorySource: resolvedSource.publicSource,
        repositorySourceKind: resolvedSource.kind,
        repositoryRef: ref,
        repositoryCommit: commitSha,
        sourceSnapshotId: snapshotId,
        sourceSnapshotCapturedAt: capturedAt,
        sourceArtifact: manifest.artifact,
        chunkKind: chunk.kind,
        chunkStableKey: chunk.stableKey,
        symbolName: chunk.symbolName,
        filePath: chunk.filePath,
        language: chunk.language,
        startLine: chunk.startLine,
        endLine: chunk.endLine,
        contentSnapshot: {
          format: 'markdown',
          capturedAt,
          charCount: chunk.text.length,
          contentHash: chunk.contentHash,
          storage: 'material_value',
        },
      },
    }))
    const warnings = [
      ...discovered.warnings,
      ...parsed.warnings,
      ...(truncatedChunkCount ? [`内容块超过 ${limits.maxChunks} 条，已截断 ${truncatedChunkCount} 条`] : []),
    ]
    const result = {
      version: 1,
      snapshot: {
        id: snapshotId,
        sourceKey,
        sourceKind: resolvedSource.kind,
        source: resolvedSource.publicSource,
        repositoryName,
        ref,
        commitSha,
        capturedAt,
        fileCount: parsed.files.length,
        chunkCount: chunks.length,
        totalBytes: discovered.totalBytes,
        artifact: manifest.artifact,
      },
      chunks,
      difference,
      warnings,
      cached: false,
    }
    await writePrivateTextFileAtomic(path.join(stagingDirectory, 'manifest.json'), JSON.stringify(manifest))
    await writePrivateTextFileAtomic(path.join(stagingDirectory, 'result.json'), JSON.stringify(result))
    try {
      await rename(stagingDirectory, snapshotDirectory)
    } catch (error) {
      if (error?.code !== 'EEXIST' && error?.code !== 'ENOTEMPTY') throw error
      await rm(stagingDirectory, { recursive: true, force: true })
      const concurrent = await readJson(path.join(snapshotDirectory, 'result.json'))
      if (concurrent) return { ...concurrent, cached: true }
      throw error
    }
    await writePrivateTextFileAtomic(
      path.join(sourceDirectory, 'latest.json'),
      JSON.stringify({ snapshotId, commitSha, capturedAt }),
    )
    return result
  } finally {
    // 失败的归档、解析或写盘不能累积半成品；已原子发布的快照目录不在清理范围。
    await Promise.all([
      rm(workspace, { recursive: true, force: true }),
      ...(pendingSnapshotDirectory ? [rm(pendingSnapshotDirectory, { recursive: true, force: true })] : []),
    ])
  }
}

async function resolveRepositorySource(source, ref, allowedLocalRoots, allowedRemoteHosts) {
  if (/^https?:\/\//i.test(source)) {
    const { url, curlResolve } = await validateRemoteRepositoryUrl(source, allowedRemoteHosts)
    return {
      kind: 'remote',
      url: url.href,
      curlResolve,
      identity: url.href,
      publicSource: url.href,
      name: path.posix.basename(url.pathname).replace(/\.git$/i, '') || url.hostname,
    }
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(source)) {
    throw new Error('远程代码仓库只支持不含账号密码的 HTTP 或 HTTPS 地址')
  }
  const roots = await normalizeRoots(allowedLocalRoots)
  if (!roots.length) throw new Error('服务器本地仓库导入未启用，请配置 CODE_REPOSITORY_ALLOWED_ROOTS 或使用 HTTPS 仓库地址')
  const resolvedPath = await realpath(path.resolve(source)).catch(() => '')
  if (!resolvedPath || !roots.some((root) => isPathInside(root, resolvedPath))) {
    throw new Error('本地仓库路径不在允许目录中')
  }
  await gitText(resolvedPath, ['rev-parse', '--is-inside-work-tree'], DEFAULT_GIT_TIMEOUT_MS)
  return {
    kind: 'local',
    path: resolvedPath,
    identity: resolvedPath,
    publicSource: resolvedPath,
    name: path.basename(resolvedPath),
    ref,
  }
}

async function validateRemoteRepositoryUrl(source, allowedRemoteHosts) {
  let url
  try {
    url = new URL(source)
  } catch {
    throw new Error('Git 仓库网址无效')
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('远程代码仓库只支持不含账号密码的 HTTP 或 HTTPS 地址')
  }
  const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80))
  if (![80, 443].includes(port)) throw new Error('Git 仓库网址仅允许使用 80 或 443 端口')
  url.hash = ''
  const allowedHosts = normalizeHostList(allowedRemoteHosts)
  if (allowedHosts.length && !allowedHosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))) {
    throw new Error('Git 仓库域名不在 CODE_REPOSITORY_ALLOWED_HOSTS 允许列表中')
  }
  const addresses = await lookup(url.hostname, { all: true, verbatim: true }).catch(() => [])
  if (!addresses.length || addresses.some((entry) => isPrivateNetworkAddress(entry.address))) {
    throw new Error('不能读取本机、内网或保留地址中的 Git 仓库')
  }
  const address = addresses[0].address.includes(':') ? `[${addresses[0].address}]` : addresses[0].address
  return { url, curlResolve: `${url.hostname}:${port}:${address}` }
}

async function fetchRemoteRepository(url, curlResolve, ref, workspace, timeoutMs) {
  const repositoryPath = path.join(workspace, 'repository.git')
  await mkdir(repositoryPath, { recursive: false })
  await git(repositoryPath, ['init', '--bare', repositoryPath], timeoutMs, { repositoryArgument: false })
  await git(repositoryPath, ['fetch', '--no-tags', '--depth=1', url, ref], timeoutMs, { curlResolve })
  return repositoryPath
}

async function listRepositoryFiles(repositoryPath, commitSha, options, limits) {
  const output = await gitBuffer(repositoryPath, ['ls-tree', '-r', '-z', '--long', commitSha], limits.gitTimeoutMs, limits.maxFiles * 512)
  const records = output.toString('utf8').split('\0').filter(Boolean)
  const files = []
  const warnings = []
  let totalBytes = 0
  for (const record of records) {
    const match = record.match(/^(\d+)\s+blob\s+([0-9a-f]+)\s+(-|\d+)\t([\s\S]+)$/)
    if (!match) continue
    const file = {
      mode: match[1],
      blobHash: match[2],
      size: match[3] === '-' ? 0 : Number(match[3]),
      path: match[4],
    }
    if (!repositoryFileAccepted(file.path, options)) continue
    if (file.size > limits.maxFileBytes) {
      warnings.push(`${file.path} 超过单文件限制，已跳过`)
      continue
    }
    if (files.length >= limits.maxFiles) {
      warnings.push(`代码文件超过 ${limits.maxFiles} 个，其余文件已跳过`)
      break
    }
    if (totalBytes + file.size > limits.maxTotalBytes) {
      warnings.push(`代码正文超过 ${formatBytes(limits.maxTotalBytes)}，其余文件已跳过`)
      break
    }
    files.push(file)
    totalBytes += file.size
  }
  return { files, warnings, totalBytes }
}

async function readGitBlobs(repositoryPath, files, limits) {
  if (!files.length) return []
  const child = trackedGitProcess(spawn('git', gitGlobalArguments(repositoryPath, ['cat-file', '--batch']), {
    env: gitEnvironment(),
    stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32',
  }))
  child.stdin.end(`${files.map((file) => file.blobHash).join('\n')}\n`)
  const output = []
  const errors = []
  let outputBytes = 0
  child.stdout.on('data', (chunk) => {
    outputBytes += chunk.length
    if (outputBytes > limits.maxTotalBytes + files.length * 200) {
      child.kill('SIGKILL')
      return
    }
    output.push(chunk)
  })
  child.stderr.on('data', (chunk) => errors.push(chunk))
  const exitCode = await waitForChild(child, limits.gitTimeoutMs)
  if (exitCode !== 0) throw new Error(`读取 Git 文件失败：${Buffer.concat(errors).toString('utf8').trim() || `退出码 ${exitCode}`}`)
  const buffer = Buffer.concat(output)
  const decoded = []
  let offset = 0
  for (const file of files) {
    const headerEnd = buffer.indexOf(10, offset)
    if (headerEnd < 0) throw new Error(`Git 对象响应不完整：${file.path}`)
    const header = buffer.subarray(offset, headerEnd).toString('utf8')
    const match = header.match(/^([0-9a-f]+)\s+blob\s+(\d+)$/)
    if (!match) throw new Error(`Git 对象响应无效：${file.path}`)
    const size = Number(match[2])
    const start = headerEnd + 1
    const end = start + size
    if (end > buffer.length) throw new Error(`Git 文件读取不完整：${file.path}`)
    try {
      decoded.push({
        ...file,
        content: new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(start, end)),
      })
    } catch {
      // 非 UTF-8 文件由代码仓库导入器安全跳过，不以替换字符污染快照正文。
    }
    offset = end + 1
  }
  return decoded
}

async function createRepositoryArchive(repositoryPath, commitSha, archivePath, limits) {
  const child = trackedGitProcess(spawn('git', gitGlobalArguments(repositoryPath, [
    'archive',
    '--format=tar.gz',
    commitSha,
  ]), {
    env: gitEnvironment(),
    stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32',
  }))
  const errors = []
  child.stderr.on('data', (chunk) => errors.push(chunk))
  let archiveBytes = 0
  let limitError = null
  const sizeLimiter = new Transform({
    transform(chunk, _encoding, callback) {
      archiveBytes += chunk.length
      if (archiveBytes > limits.maxArchiveBytes) {
        limitError = new Error(`代码仓库快照超过 ${formatBytes(limits.maxArchiveBytes)}，请缩小仓库或提高快照限制`)
        callback(limitError)
        return
      }
      callback(null, chunk)
    },
  })
  const exit = waitForChild(child, limits.gitTimeoutMs)
  const archive = pipeline(child.stdout, sizeLimiter, createWriteStream(archivePath, {
    flags: 'wx',
    mode: PRIVATE_FILE_MODE,
  }))
  try {
    await Promise.all([
      archive,
      exit.then((exitCode) => {
        if (exitCode !== 0) {
          throw new Error(`创建 Git 快照失败：${Buffer.concat(errors).toString('utf8').trim() || `退出码 ${exitCode}`}`)
        }
      }),
    ])
  } catch (error) {
    child.kill('SIGKILL')
    // 限流会触发 Git 提前退出；等待写流关闭再清理，并保留更具体的容量错误。
    await Promise.allSettled([archive, exit])
    await rm(archivePath, { force: true })
    throw limitError ?? error
  }
}

async function gitText(repositoryPath, args, timeoutMs) {
  const output = await git(repositoryPath, args, timeoutMs)
  return `${output.stdout ?? ''}`.trim()
}

async function gitBuffer(repositoryPath, args, timeoutMs, maxBuffer) {
  const result = await executeGitFile('git', gitGlobalArguments(repositoryPath, args), {
    encoding: 'buffer',
    env: gitEnvironment(),
    maxBuffer: Math.max(1024 * 1024, maxBuffer),
    timeout: timeoutMs,
  }).catch((error) => {
    throw gitError(error)
  })
  return result.stdout
}

async function git(repositoryPath, args, timeoutMs, options = {}) {
  return executeGitFile('git', gitGlobalArguments(repositoryPath, args, options), {
    encoding: 'utf8',
    env: gitEnvironment(),
    maxBuffer: 8 * 1024 * 1024,
    timeout: timeoutMs,
  }).catch((error) => {
    throw gitError(error)
  })
}

// 父线程记录进程组，Worker 超时/崩溃时仍能停止 Git 与其网络子进程。
function trackedGitProcess(child) {
  if (child.pid) parentPort?.postMessage({ type: 'child', pid: child.pid, active: true })
  child.once('close', () => { if (child.pid) parentPort?.postMessage({ type: 'child', pid: child.pid, active: false }) })
  return child
}

function executeGitFile(command, args, options) {
  const promise = execFileAsync(command, args, { ...options, detached: process.platform !== 'win32' })
  trackedGitProcess(promise.child)
  return promise
}

function gitGlobalArguments(repositoryPath, args, options = {}) {
  return [
    '-c', 'protocol.file.allow=never',
    '-c', 'protocol.ext.allow=never',
    '-c', 'http.followRedirects=false',
    ...(options.curlResolve ? ['-c', `http.curloptResolve=+${options.curlResolve}`] : []),
    ...(options.repositoryArgument === false ? [] : ['-C', repositoryPath]),
    ...args,
  ]
}

function gitEnvironment() {
  return {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
    GIT_LFS_SKIP_SMUDGE: '1',
  }
}

function gitError(error) {
  const detail = `${error?.stderr ?? error?.message ?? error}`.trim().split('\n').slice(-3).join(' ')
  const result = new Error(`Git 仓库处理失败：${detail || '未知错误'}`)
  result.code = error?.code ?? ''
  return result
}

function waitForChild(child, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error('读取 Git 仓库超时'))
    }, timeoutMs)
    child.once('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      resolve(Number(code ?? 1))
    })
  })
}

function normalizeLimits(value = {}) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  return {
    maxFiles: boundedInteger(source.maxFiles, DEFAULT_MAX_FILES, 1, 20_000),
    maxFileBytes: boundedInteger(source.maxFileBytes, DEFAULT_MAX_FILE_BYTES, 4 * 1024, 16 * 1024 * 1024),
    maxTotalBytes: boundedInteger(source.maxTotalBytes, DEFAULT_MAX_TOTAL_BYTES, 64 * 1024, 256 * 1024 * 1024),
    maxArchiveBytes: boundedInteger(source.maxArchiveBytes, DEFAULT_MAX_ARCHIVE_BYTES, 1024 * 1024, 2 * 1024 * 1024 * 1024),
    maxChunks: boundedInteger(source.maxChunks, DEFAULT_MAX_CHUNKS, 1, 50_000),
    gitTimeoutMs: boundedInteger(source.gitTimeoutMs, DEFAULT_GIT_TIMEOUT_MS, 5_000, 10 * 60_000),
  }
}

function manifestLimits(limits) {
  return {
    maxFiles: limits.maxFiles,
    maxFileBytes: limits.maxFileBytes,
    maxTotalBytes: limits.maxTotalBytes,
    maxArchiveBytes: limits.maxArchiveBytes,
    maxChunks: limits.maxChunks,
  }
}

function chunkManifest(chunk) {
  return {
    stableKey: chunk.stableKey,
    kind: chunk.kind,
    symbolName: chunk.symbolName,
    filePath: chunk.filePath,
    language: chunk.language,
    startLine: chunk.startLine,
    endLine: chunk.endLine,
    contentHash: chunk.contentHash,
  }
}

function emptyDifference() {
  return {
    changed: false,
    files: { added: [], removed: [], changed: [] },
    symbols: { added: [], removed: [], changed: [] },
    summary: {
      addedFiles: 0,
      removedFiles: 0,
      changedFiles: 0,
      addedSymbols: 0,
      removedSymbols: 0,
      changedSymbols: 0,
    },
  }
}

function repositoryDisplayName(source) {
  return `${source.name ?? ''}`.trim() || '代码仓库'
}

async function normalizeRoots(value) {
  const values = Array.isArray(value) ? value : `${value ?? ''}`.split(',')
  return Promise.all(values
    .map((entry) => `${entry ?? ''}`.trim())
    .filter(Boolean)
    .map(async (entry) => realpath(path.resolve(entry)).catch(() => path.resolve(entry))))
}

function normalizeHostList(value) {
  const values = Array.isArray(value) ? value : `${value ?? ''}`.split(',')
  return values.map((entry) => `${entry ?? ''}`.trim().toLowerCase().replace(/^\.+/, '')).filter(Boolean)
}

async function readJson(filePath) {
  try {
    const parsed = JSON.parse(await readFile(filePath, 'utf8'))
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

async function fileSha256(filePath) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(filePath)) hash.update(chunk)
  return hash.digest('hex')
}

function formatBytes(value) {
  if (value < 1024 * 1024) return `${Math.ceil(value / 1024)} KB`
  return `${Math.ceil(value / (1024 * 1024))} MB`
}

function boundedInteger(value, fallback, min, max) {
  const number = Math.floor(Number(value))
  return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}
