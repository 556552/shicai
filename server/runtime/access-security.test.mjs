import assert from 'node:assert/strict'
import { createHash, createHmac } from 'node:crypto'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import test from 'node:test'
import {
  accessTokenAllowsCommand,
  accessTokenHasScope,
  desktopServiceProof,
  initializeAccessConfig,
  issueAccessToken,
  issueFeedbackWatchAccessToken,
  loadAccessAudit,
  verifyAccessPassword,
  verifyAccessToken,
} from './access.mjs'

const execFileAsync = promisify(execFile)

function request(ip, userAgent, token = '') {
  return {
    headers: {
      'user-agent': userAgent,
      ...(token ? { 'x-access-token': token } : {}),
    },
    socket: { remoteAddress: ip },
  }
}

test('access sessions retain their creation source and latest source independently', async () => {
  const previousDesktopMode = process.env.LOCAL_DESKTOP
  const previousDesktopPassword = process.env.DESKTOP_ACCESS_PASSWORD
  process.env.LOCAL_DESKTOP = '1'
  process.env.DESKTOP_ACCESS_PASSWORD = 'a'.repeat(64)
  try {
    await initializeAccessConfig({ allowGeneratedPassword: false })
  } finally {
    if (previousDesktopMode === undefined) delete process.env.LOCAL_DESKTOP
    else process.env.LOCAL_DESKTOP = previousDesktopMode
    if (previousDesktopPassword === undefined) delete process.env.DESKTOP_ACCESS_PASSWORD
    else process.env.DESKTOP_ACCESS_PASSWORD = previousDesktopPassword
  }

  const token = issueAccessToken(request('10.0.0.1', 'Browser A'), {
    allowedCommands: ['bookmark_save'],
    scope: 'bookmarklet',
    ttlMs: 60_000,
  })
  const latestRequest = request('10.0.0.2', 'Browser B', token)

  assert.equal(verifyAccessToken(token, latestRequest), true)
  assert.equal(accessTokenAllowsCommand(token, 'bookmark_save', latestRequest), true)
  assert.equal(accessTokenAllowsCommand(token, 'save_app_settings', latestRequest), false)
  assert.equal(accessTokenHasScope(token, 'bookmarklet', latestRequest), true)
  const ordinaryToken = issueAccessToken(latestRequest)
  assert.equal(accessTokenHasScope(ordinaryToken, 'bookmarklet', latestRequest), false)

  const current = loadAccessAudit(latestRequest).sessions.find((session) => session.current)
  assert.equal(current?.createdIp, '10.0.0.1')
  assert.equal(current?.createdUserAgent, 'Browser A')
  assert.equal(current?.lastIp, '10.0.0.2')
  assert.equal(current?.lastUserAgent, 'Browser B')
  assert.equal(Date.parse(current.expiresAt) - Date.parse(current.createdAt), 60_000)

  const replacement = issueAccessToken(latestRequest, {
    allowedCommands: ['bookmark_save'],
    scope: 'bookmarklet',
    replaceScope: true,
  })
  assert.equal(verifyAccessToken(token, latestRequest), false)
  assert.equal(verifyAccessToken(replacement, latestRequest), true)

  const previousWatchSecret = process.env.FEEDBACK_WATCH_TOKEN_SECRET
  process.env.FEEDBACK_WATCH_TOKEN_SECRET = 'watch-test-secret-'.repeat(3)
  try {
    const watch = issueFeedbackWatchAccessToken('watch-device-test', 60_000)
    assert.equal(verifyAccessToken(watch.token, latestRequest), true)
    assert.equal(accessTokenAllowsCommand(watch.token, 'sync_feedback_watch_actions', latestRequest), true)
    assert.equal(accessTokenAllowsCommand(watch.token, 'save_app_settings', latestRequest), false)
    assert.equal(accessTokenHasScope(watch.token, 'feedback-watch', latestRequest), true)
    assert.equal(verifyAccessToken(`${watch.token}tampered`, latestRequest), false)
  } finally {
    if (previousWatchSecret === undefined) delete process.env.FEEDBACK_WATCH_TOKEN_SECRET
    else process.env.FEEDBACK_WATCH_TOKEN_SECRET = previousWatchSecret
  }

  const firstVerification = verifyAccessPassword('incorrect-password', latestRequest)
  await assert.rejects(
    verifyAccessPassword('another-incorrect-password', latestRequest),
    (error) => error?.statusCode === 429,
  )
  assert.equal(await firstVerification, false)
})

test('desktop health proves sidecar identity without exposing its temporary secret', () => {
  const previousDesktopMode = process.env.LOCAL_DESKTOP
  const previousDesktopPassword = process.env.DESKTOP_ACCESS_PASSWORD
  process.env.LOCAL_DESKTOP = '1'
  process.env.DESKTOP_ACCESS_PASSWORD = '01'.repeat(32)
  try {
    assert.equal(
      desktopServiceProof('desktop-challenge-1'),
      '0a94c8b27a85e8c48be4ad838e0f95b8bdca57337167f04eb0267cdc83f21770',
    )
    assert.equal(desktopServiceProof('short'), '')
  } finally {
    if (previousDesktopMode === undefined) delete process.env.LOCAL_DESKTOP
    else process.env.LOCAL_DESKTOP = previousDesktopMode
    if (previousDesktopPassword === undefined) delete process.env.DESKTOP_ACCESS_PASSWORD
    else process.env.DESKTOP_ACCESS_PASSWORD = previousDesktopPassword
  }
})

test('successful login upgrades a legacy password digest without changing the password', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'random-token-studio-access-'))
  const password = 'legacy-password-for-upgrade'
  const salt = '0123456789abcdef0123456789abcdef'
  const passwordHash = createHash('sha256').update(`${salt}:${password}`).digest('hex')
  const accessPath = path.join(directory, 'access.json')
  await writeFile(accessPath, JSON.stringify({
    required: true,
    source: 'file',
    readOnly: false,
    salt,
    passwordHash,
  }))

  try {
    const moduleUrl = new URL('./access.mjs', import.meta.url).href
    const script = `
      process.env.APP_DATA_DIR = ${JSON.stringify(directory)}
      const access = await import(${JSON.stringify(moduleUrl)})
      await access.initializeAccessConfig({ allowGeneratedPassword: false })
      const verification = access.verifyAccessPassword(${JSON.stringify(password)})
      await access.saveAccessMode({ readOnly: true })
      if (!await verification) process.exit(2)
    `
    await execFileAsync(process.execPath, ['--input-type=module', '-e', script])

    const upgraded = JSON.parse(await readFile(accessPath, 'utf8'))
    assert.equal(upgraded.algorithm, 'pbkdf2-sha256')
    assert.equal(upgraded.iterations, 600000)
    assert.equal(upgraded.readOnly, true)
    assert.notEqual(upgraded.salt, salt)
    assert.notEqual(upgraded.passwordHash, passwordHash)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})


test('signed watch sessions reject malformed timestamps even with a valid signature', () => {
  const previous = process.env.FEEDBACK_WATCH_TOKEN_SECRET
  const secret = 'algorithm-watch-test-secret-'.repeat(3)
  process.env.FEEDBACK_WATCH_TOKEN_SECRET = secret
  try {
    const issued = issueFeedbackWatchAccessToken('algorithm-watch-device', 60_000)
    const key = createHash('sha256').update(secret).digest()
    for (const overrides of [{ exp: 'not-a-time' }, { exp: undefined }, { iat: 'not-a-time' }, { iat: issued.claims.exp + 1 }]) {
      const payload = Buffer.from(JSON.stringify({ ...issued.claims, ...overrides })).toString('base64url')
      const signature = createHmac('sha256', key).update(`fwt1.${payload}`).digest('base64url')
      assert.equal(verifyAccessToken(`fwt1.${payload}.${signature}`, request('127.0.0.1', 'algorithm-test')), false)
    }
    assert.equal(verifyAccessToken(issued.token, request('127.0.0.1', 'algorithm-test')), true)
    const fractional = issueFeedbackWatchAccessToken('algorithm-watch-device', 60_000.5)
    assert.equal(verifyAccessToken(fractional.token, request('127.0.0.1', 'algorithm-test')), true)
  } finally {
    if (previous === undefined) delete process.env.FEEDBACK_WATCH_TOKEN_SECRET
    else process.env.FEEDBACK_WATCH_TOKEN_SECRET = previous
  }
})

test('access mode changes publish only after durable save and queued changes retain their own result', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'shicai-access-mode-failure-'))
  const accessPath = path.join(directory, 'access.json')
  await writeFile(accessPath, JSON.stringify({ required: false, source: 'file', readOnly: true }))
  try {
    const script = `
      import assert from 'node:assert/strict'
      import { mkdir, readFile, rename, rm } from 'node:fs/promises'
      process.env.APP_DATA_DIR = ${JSON.stringify(directory)}
      process.env.ALLOW_OPEN_ACCESS = '1'
      const access = await import(${JSON.stringify(new URL('./access.mjs', import.meta.url).href)})
      const target = ${JSON.stringify(accessPath)}
      await access.initializeAccessConfig()
      await rename(target, target + '.before')
      await mkdir(target)
      // 模拟原子替换失败：报错不能先解除仍在生效的只读限制。
      await assert.rejects(access.saveAccessMode({ readOnly: false }))
      assert.equal(access.accessReadOnly(), true)
      assert.throws(() => access.assertCommandWritable('save_app_settings'), { statusCode: 403 })
      await rm(target, { recursive: true })
      await rename(target + '.before', target)
      const observed = []
      await Promise.all([false, true].map((readOnly) => access.saveAccessMode({ readOnly }).then((result) => {
        observed.push([result.readOnly, access.accessReadOnly()])
      })))
      assert.deepEqual(observed, [[false, false], [true, true]])
      assert.equal(JSON.parse(await readFile(target, 'utf8')).readOnly, true)
      await access.saveAccessMode({ readOnly: false })
      await access.initializeAccessConfig()
      assert.equal(access.accessReadOnly(), false)
    `
    await execFileAsync(process.execPath, ['--input-type=module', '-e', script])
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
