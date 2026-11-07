export const CHANNEL = 'shicai.preview-control.v1'
export const STORAGE_KEY = 'previewControl'
const REQUEST_LIFETIME = 2500
const QUEUE_LIMIT = 8
const SEMANTIC_ERRORS = new Set(['paused', 'complete', 'nothing_to_undo'])
const MESSAGES = {
  no_preview: '当前标签页没有打开本系统的全屏预览。请先打开预览，再连接。',
  not_connected: '请先连接当前预览。',
  paused: '控制已暂停，点击“启用快捷键”后再推进。',
  complete: '已全部标记完成，可以撤销上一条。',
  nothing_to_undo: '没有可撤销的标记。',
  already_connected: '这个预览已连接其他控制端，请先在网页断开。',
  preview_mismatch: '预览已经更换，请重新连接。',
  expired: '操作等待过久，已丢弃。',
  timeout: '预览未及时响应，已断开。请检查页面后重新连接。',
  invalid_response: '预览响应无效，已断开。请重新连接。',
  closed: '预览已关闭或标签页已跳转，请重新连接。',
  busy: '操作正在进行，请稍后再试。',
  overflow: '按键过快，已断开并清空等待操作。请确认进度后重新连接。',
}

export function validState(state) {
  return state && typeof state.previewId === 'string' && state.previewId.length > 0 && state.previewId.length <= 128
    && typeof state.connected === 'boolean' && typeof state.paused === 'boolean'
    && Number.isSafeInteger(state.markedCount) && Number.isSafeInteger(state.totalCount)
    && state.markedCount >= 0 && state.totalCount >= state.markedCount
}

export function validTarget(target) {
  return target && Number.isInteger(target.tabId) && target.tabId >= 0
    && typeof target.documentId === 'string' && target.documentId.length > 0
    && typeof target.bridgeId === 'string' && target.bridgeId.length > 0 && target.bridgeId.length <= 128
    && typeof target.origin === 'string' && /^https?:\/\//.test(target.origin)
    && validState(target.state) && target.previewId === target.state.previewId && target.state.connected
}

function failure(code) { return Object.assign(new Error(MESSAGES[code] || '连接已失效，请重新连接当前预览。'), { code }) }

// The browser session keeps one explicit target. Commands themselves are never persisted or replayed.
export class PreviewController {
  constructor(browser, { now = Date.now, uuid = () => crypto.randomUUID() } = {}) {
    this.browser = browser
    this.now = now
    this.uuid = uuid
    this.target = null
    this.message = '请在全屏预览所在标签页点击“一键连接并启用”。'
    this.queue = []
    this.running = false
    this.connecting = false
    this.connectingTarget = null
    this.generation = 0
    this.stateRevision = 0
    this.inFlight = null
    this.writes = Promise.resolve()
    this.badgeText = null
    this.badgeColor = null
    this.ready = this.restore()
  }

  async restore() {
    const saved = (await this.browser.storage.session.get(STORAGE_KEY))[STORAGE_KEY]
    if (validTarget(saved?.target) && !saved.inFlight) {
      this.target = saved.target
      this.message = saved.message || '已恢复本次浏览器会话的预览连接。'
    } else if (saved?.inFlight) {
      this.message = '上次操作没有确认，已断开；不会重放。请检查预览后重新连接。'
      if (validTarget(saved.target)) this.request(saved.target, 'disconnect').catch(() => {})
      await this.save()
    }
    this.updateBadge()
  }

  save() {
    const record = { target: this.target, message: this.message, inFlight: this.inFlight }
    this.writes = this.writes.catch(() => {}).then(() => this.browser.storage.session.set({ [STORAGE_KEY]: record }))
    this.updateBadge()
    return this.writes
  }

  updateBadge() {
    const text = this.target ? (this.target.state.paused ? '暂停' : 'ON') : ''
    const color = this.target?.state.paused ? '#666a76' : '#e75d83'
    // 进度变化不改变徽标；只提交实际变化，失败时允许后续状态更新重试。
    if (text !== this.badgeText) {
      this.badgeText = text
      this.browser.action.setBadgeText({ text }).catch(() => { if (this.badgeText === text) this.badgeText = null })
    }
    if (color !== this.badgeColor) {
      this.badgeColor = color
      this.browser.action.setBadgeBackgroundColor({ color }).catch(() => { if (this.badgeColor === color) this.badgeColor = null })
    }
  }

  async snapshot(ok = true, error, includeShortcuts = true) {
    const state = { ok, error, target: this.target, message: this.message }
    if (includeShortcuts) state.shortcuts = (await this.browser.commands.getAll()).filter((item) => ['next', 'undo', 'toggle-pause'].includes(item.name))
    return state
  }

  async handle(action, { includeShortcuts = true } = {}) {
    await this.ready
    try {
      if (action === 'connect-current') await this.connectCurrent()
      else if (action === 'disconnect') await this.disconnect('已断开，快捷键不再控制任何预览。')
      else if (action === 'get-state') { if (this.target) await this.enqueue('status') }
      else if (['next', 'undo', 'pause', 'resume', 'toggle-pause'].includes(action)) await this.enqueue(action)
      else throw failure('invalid_response')
      return this.snapshot(true, undefined, includeShortcuts)
    } catch (error) {
      this.message = error.message
      await this.save()
      return this.snapshot(false, error.code || 'unavailable', includeShortcuts)
    }
  }

  async connectCurrent() {
    if (this.connecting || this.running) throw failure('busy')
    this.connecting = true
    let pendingTarget
    try {
      await this.disconnect('正在连接当前预览…')
      const generation = this.generation
      // worker 在扩展弹窗打开时可能没有 currentWindow；明确锁定最近操作的正常浏览器窗口。
      const browserWindow = await this.browser.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null)
      if (!Number.isInteger(browserWindow?.id) || browserWindow.id < 0 || browserWindow.type !== 'normal') throw failure('no_preview')
      const [tab] = await this.browser.tabs.query({ active: true, windowId: browserWindow.id })
      if (!Number.isInteger(tab?.id) || tab.windowId !== browserWindow.id || !/^https?:\/\//.test(tab.url || '')) throw failure('no_preview')
      this.connectingTarget = { tabId: tab.id }
      const [injection] = await this.browser.scripting.executeScript({ target: { tabId: tab.id, frameIds: [0] }, files: ['content-script.js'] })
      if (generation !== this.generation) throw failure('closed')
      if (injection?.frameId !== 0 || !injection.documentId || !injection.result?.bridgeId) throw failure('no_preview')
      const target = { tabId: tab.id, documentId: injection.documentId, bridgeId: injection.result.bridgeId, origin: new URL(tab.url).origin }
      const preview = await this.request(target, 'status')
      if (!preview.ok || !validState(preview.state)) throw failure(preview.error || 'no_preview')
      if (generation !== this.generation) throw failure('closed')
      target.previewId = preview.state.previewId
      pendingTarget = target
      this.connectingTarget = target
      const connected = await this.request(target, 'connect')
      if (generation !== this.generation) {
        this.request(target, 'disconnect').catch(() => {})
        throw failure('closed')
      }
      if (!connected.ok) throw failure(connected.error || 'invalid_response')
      if (!validState(connected.state) || !connected.state.connected || !connected.state.paused) throw failure('invalid_response')
      this.target = { ...target, state: connected.state }
      this.message = '正在启用当前预览…'
      await this.save()
      if (generation !== this.generation) throw failure('closed')
      // 一次明确点击完成绑定与启用；复用串行队列，收到启用回执后才报告成功。
      await this.enqueue('resume')
      if (generation !== this.generation || !this.target) throw failure('closed')
      if (this.target.state.paused) throw failure('paused')
    } catch (error) {
      if (this.target && pendingTarget?.bridgeId === this.target.bridgeId) await this.disconnect(error.message)
      else if (pendingTarget) await this.request(pendingTarget, 'disconnect').catch(() => {})
      throw error
    } finally { this.connecting = false; this.connectingTarget = null }
  }

  async request(target, action, expiresAt = this.now() + REQUEST_LIFETIME) {
    if (expiresAt <= this.now()) throw failure('expired')
    const requestId = this.uuid()
    const packet = { type: 'bridge-command', channel: CHANNEL, bridgeId: target.bridgeId, requestId, action,
      previewId: target.previewId, expiresAt }
    let timer
    try {
      const response = await Promise.race([
        this.browser.tabs.sendMessage(target.tabId, packet, { documentId: target.documentId, frameId: 0 }),
        new Promise((_, reject) => { timer = setTimeout(() => reject(failure('timeout')), Math.max(1, expiresAt - this.now()) + 150) }),
      ])
      if (!response || response.bridgeId !== target.bridgeId || response.requestId !== requestId || typeof response.ok !== 'boolean') throw failure('invalid_response')
      if (response.state && (!validState(response.state) || (target.previewId && response.state.previewId !== target.previewId))) throw failure('preview_mismatch')
      if (response.ok && !response.state) throw failure('invalid_response')
      return response
    } catch (error) {
      throw error.code ? error : failure('closed')
    } finally { clearTimeout(timer) }
  }

  enqueue(action) {
    if (!this.target) return Promise.reject(failure('not_connected'))
    if (['next', 'undo'].includes(action) && this.target.state.paused) return Promise.reject(failure('paused'))
    // A pause cancels waiting presses; the one already delivered is allowed to acknowledge first.
    if (action === 'pause' || (action === 'toggle-pause' && !this.target.state.paused)) {
      this.cancelQueue('paused')
      action = 'pause'
    }
    if (this.queue.length >= QUEUE_LIMIT) {
      this.disconnect(MESSAGES.overflow).catch(() => {})
      return Promise.reject(failure('overflow'))
    }
    const promise = new Promise((resolve, reject) => this.queue.push({ action, expiresAt: this.now() + REQUEST_LIFETIME, resolve, reject }))
    this.drain()
    return promise
  }

  async drain() {
    if (this.running) return
    this.running = true
    try {
      while (this.target && this.queue.length) {
        const item = this.queue.shift()
        if (item.expiresAt <= this.now()) { item.reject(failure('expired')); continue }
        const target = this.target
        const generation = this.generation
        const stateRevision = this.stateRevision
        const action = item.action === 'toggle-pause' ? (target.state.paused ? 'resume' : 'pause') : item.action
        try {
          if (['next', 'undo'].includes(action) && target.state.paused) throw failure('paused')
          this.inFlight = { action, expiresAt: item.expiresAt }
          await this.save()
          if (generation !== this.generation) throw failure('closed')
          const response = await this.request(target, action, item.expiresAt)
          if (generation !== this.generation) throw failure('closed')
          // A later page-side pause/click wins over an older command/status response.
          if (response.state && stateRevision === this.stateRevision) this.target = { ...target, state: response.state }
          if (!response.ok) throw failure(response.error || 'invalid_response')
          if (!response.state.connected) throw failure('closed')
          this.message = this.target.state.paused ? '已暂停预览控制；浏览器仍可能占用已设置的全局快捷键。' : '快捷键已启用，右屏操作时可推进此预览。'
          this.inFlight = null
          await this.save()
          item.resolve()
        } catch (error) {
          if (generation === this.generation) {
            this.inFlight = null
            if (!SEMANTIC_ERRORS.has(error.code)) await this.disconnect(error.message)
            else { this.message = error.message; await this.save() }
          }
          item.reject(error)
        }
      }
    } finally { this.running = false }
  }

  cancelQueue(code = 'closed') {
    for (const item of this.queue.splice(0)) item.reject(failure(code))
  }

  async disconnect(message = MESSAGES.closed) {
    const previous = this.target
    this.generation += 1
    this.target = null
    this.inFlight = null
    this.cancelQueue()
    this.message = message
    await this.save()
    // Revocation is best-effort, but never reconnects or replays an uncertain command.
    if (previous) await this.request(previous, 'disconnect').catch(() => {})
  }

  async pageEvent(message, sender) {
    await this.ready
    const target = this.target || this.connectingTarget
    if (!target || sender.id !== this.browser.runtime.id || sender.tab?.id !== target.tabId
      || sender.frameId !== 0 || sender.documentId !== target.documentId || message.bridgeId !== target.bridgeId) return
    if (!['state', 'closed'].includes(message.kind)) return
    if (message.previewId !== target.previewId || message.kind === 'closed') {
      await this.disconnect(MESSAGES.closed)
    } else if (message.kind === 'state' && validState(message.state) && message.state.previewId === target.previewId) {
      if (!message.state.connected) await this.disconnect(MESSAGES.closed)
      else if (this.target) {
        // 启用期间的广播不能替代 ACK；页面主动暂停仍立即生效，避免旧回执覆盖它。
        if (this.connecting && this.inFlight?.action === 'resume' && !message.state.paused) return
        this.stateRevision += 1
        this.target = { ...target, state: message.state }
        if (message.state.paused) this.cancelQueue('paused')
        await this.save()
      }
    }
  }

  async tabChanged(tabId) {
    await this.ready
    if (this.target?.tabId === tabId || this.connectingTarget?.tabId === tabId) await this.disconnect(MESSAGES.closed)
  }
}