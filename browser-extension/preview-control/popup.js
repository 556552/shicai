const elements = Object.fromEntries(['status-dot', 'status', 'target', 'progress', 'message', 'connect', 'toggle', 'actions', 'next', 'undo', 'disconnect', 'shortcuts', 'shortcut-list', 'shortcut-warning'].map((id) => [id, document.getElementById(id)]))
let target = null
let busy = false

function render(state) {
  target = state.target || null
  const paused = target?.state.paused ?? true
  elements.status.textContent = target ? (paused ? '已连接 · 暂停中' : '快捷键已启用') : '尚未连接'
  elements['status-dot'].className = `dot${target ? (paused ? ' paused' : ' active') : ''}`
  elements.target.hidden = !target
  elements.target.textContent = target?.origin || ''
  elements.progress.hidden = !target
  elements.progress.textContent = target ? `${target.state.markedCount} / ${target.state.totalCount} 已标记` : ''
  elements.message.textContent = state.message || '请先打开全屏预览并连接。'
  elements.connect.hidden = Boolean(target)
  elements.toggle.hidden = !target
  elements.toggle.textContent = paused ? '启用快捷键' : '暂停控制'
  elements.actions.hidden = !target
  for (const id of ['connect', 'toggle', 'disconnect']) elements[id].disabled = busy
  elements.next.disabled = busy || paused || target?.state.markedCount >= target?.state.totalCount
  elements.undo.disabled = busy || paused || !(target?.state.markedCount > 0)
  if (state.shortcuts) {
    const names = { next: '推进', undo: '撤销', 'toggle-pause': '暂停 / 继续' }
    elements['shortcut-list'].replaceChildren()
    let missing = false
    for (const name of ['next', 'undo', 'toggle-pause']) {
      const shortcut = state.shortcuts.find((item) => item.name === name)?.shortcut || ''
      const row = document.createElement('div')
      row.className = 'shortcut-row'
      const label = document.createElement('dt')
      label.textContent = names[name]
      const value = document.createElement('dd')
      const key = document.createElement('kbd')
      key.textContent = shortcut || '未绑定'
      missing ||= !shortcut
      value.append(key)
      row.append(label, value)
      elements['shortcut-list'].append(row)
    }
    elements['shortcut-warning'].hidden = !missing
    elements['shortcut-warning'].textContent = '有快捷键未绑定或发生冲突，请点击“修改”设置可用组合键。'
  }
}

async function command(action) {
  busy = true
  for (const id of ['connect', 'toggle', 'next', 'undo', 'disconnect']) elements[id].disabled = true
  try {
    const state = await chrome.runtime.sendMessage({ type: 'popup-command', action })
    busy = false
    render(state || { message: '扩展未响应，请重新打开面板。' })
  } catch {
    busy = false
    render({ message: '连接已失效，请重新打开面板后连接。' })
  }
}

elements.connect.addEventListener('click', () => command('connect-current'))
elements.toggle.addEventListener('click', () => command(target?.state.paused ? 'resume' : 'pause'))
for (const action of ['next', 'undo', 'disconnect']) elements[action].addEventListener('click', () => command(action))
elements.shortcuts.addEventListener('click', async () => {
  const edge = /Edg\//.test(navigator.userAgent)
  try { await chrome.tabs.create({ url: `${edge ? 'edge' : 'chrome'}://extensions/shortcuts` }); window.close() }
  catch { elements.message.textContent = `请在地址栏打开 ${edge ? 'edge' : 'chrome'}://extensions/shortcuts，并将作用范围设为“全局”。` }
})
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && changes.previewControl?.newValue) render(changes.previewControl.newValue)
})
command('get-state')