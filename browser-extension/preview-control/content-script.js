(() => {
  if (window !== window.top || !/^https?:$/.test(window.location.protocol)) return null
  const existing = globalThis.__shicaiPreviewControlBridge
  if (existing) return { bridgeId: existing.bridgeId }
  const channel = 'shicai.preview-control.v1'
  const bridgeId = crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (value) => value.toString(16).padStart(2, '0')).join('')
  const pending = new Map()
  let previewId = null
  let stopped = false
  const validID = (value) => typeof value === 'string' && value.length > 0 && value.length <= 128
  const validState = (value) => value && validID(value.previewId) && typeof value.connected === 'boolean'
    && typeof value.paused === 'boolean' && Number.isSafeInteger(value.markedCount) && Number.isSafeInteger(value.totalCount)
    && value.markedCount >= 0 && value.totalCount >= value.markedCount
  const notify = (kind, state, id = previewId) => {
    chrome.runtime.sendMessage({ type: 'bridge-event', bridgeId, kind, previewId: id, state }).catch(() => {})
  }
  const settle = (requestId, response) => {
    const item = pending.get(requestId)
    if (!item) return
    clearTimeout(item.timer)
    pending.delete(requestId)
    item.reply({ bridgeId, requestId, ...response })
  }

  const onPageMessage = (event) => {
    const message = event.data
    if (event.source !== window || event.origin !== window.location.origin || !message || message.channel !== channel
      || message.source !== 'page' || message.bridgeId !== bridgeId) return
    if (message.kind === 'response') {
      const item = pending.get(message.requestId)
      if (!item || typeof message.ok !== 'boolean' || item.expiresAt <= Date.now()) return
      if (message.state && (!validState(message.state) || (item.previewId && message.state.previewId !== item.previewId))) {
        settle(message.requestId, { ok: false, error: 'preview_mismatch' })
        return
      }
      if (message.ok && !validState(message.state)) return
      if (message.ok && item.action === 'connect') previewId = message.state.previewId
      if (message.ok && item.action === 'disconnect') previewId = null
      settle(message.requestId, { ok: message.ok, error: typeof message.error === 'string' ? message.error : undefined, state: message.state })
    } else if (['state', 'closed'].includes(message.kind) && previewId && validID(message.previewId)) {
      if (message.kind === 'state' && (!validState(message.state) || message.state.previewId !== message.previewId)) return
      const oldPreview = previewId
      if (message.kind === 'closed' || message.previewId !== previewId || !message.state.connected) previewId = null
      notify(message.kind, message.state, message.previewId)
      if (!previewId) {
        for (const requestId of [...pending.keys()]) settle(requestId, { ok: false, error: oldPreview === message.previewId ? 'closed' : 'preview_mismatch' })
      }
    }
  }
  window.addEventListener('message', onPageMessage)

  const onExtensionMessage = (message, sender, reply) => {
    if (sender.id !== chrome.runtime.id || message?.type !== 'bridge-command' || message.channel !== channel || message.bridgeId !== bridgeId) return false
    const reject = (error) => { reply({ requestId: message.requestId, bridgeId, ok: false, error }); return false }
    if (stopped || !validID(message.requestId) || !['status', 'connect', 'next', 'undo', 'pause', 'resume', 'disconnect'].includes(message.action)) return reject('invalid_request')
    const remaining = message.expiresAt - Date.now()
    if (!Number.isFinite(remaining) || remaining <= 0 || remaining > 3000) return reject('expired')
    if (message.action !== 'status' && !validID(message.previewId)) return reject('invalid_request')
    if (pending.has(message.requestId) || pending.size >= 3) return reject('busy')
    const timer = setTimeout(() => settle(message.requestId, { ok: false, error: 'timeout' }), remaining)
    pending.set(message.requestId, { reply, timer, action: message.action, previewId: message.previewId, expiresAt: message.expiresAt })
    window.postMessage({ channel, source: 'extension', kind: 'request', requestId: message.requestId, bridgeId,
      action: message.action, previewId: message.previewId, expiresAt: message.expiresAt }, window.location.origin)
    return true
  }
  chrome.runtime.onMessage.addListener(onExtensionMessage)

  window.addEventListener('pagehide', () => {
    stopped = true
    delete globalThis.__shicaiPreviewControlBridge
    window.removeEventListener('message', onPageMessage)
    chrome.runtime.onMessage.removeListener(onExtensionMessage)
    notify('closed', undefined)
    for (const requestId of [...pending.keys()]) settle(requestId, { ok: false, error: 'closed' })
    previewId = null
  }, { once: true })
  globalThis.__shicaiPreviewControlBridge = { bridgeId }
  return { bridgeId }
})()