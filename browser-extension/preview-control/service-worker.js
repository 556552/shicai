import { PreviewController } from './controller.mjs'

export const controller = new PreviewController(chrome)

// Register listeners synchronously so events can wake a suspended MV3 worker.
chrome.commands.onCommand.addListener((command) => {
  // 全局按键没有弹窗快照消费者，避免每次推进都跨进程查询快捷键配置。
  if (['next', 'undo', 'toggle-pause'].includes(command)) controller.handle(command, { includeShortcuts: false }).catch(() => {})
})

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false
  if (message?.type === 'bridge-event' && sender.tab) {
    controller.pageEvent(message, sender).then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }))
    return true
  }
  if (message?.type !== 'popup-command' || sender.tab || sender.url !== chrome.runtime.getURL('popup.html')) return false
  controller.handle(message.action).then(sendResponse, () => sendResponse({ ok: false, message: '扩展暂不可用，请重新打开扩展面板。' }))
  return true
})

chrome.tabs.onRemoved.addListener((tabId) => { controller.tabChanged(tabId).catch(() => {}) })
chrome.tabs.onUpdated.addListener((tabId, changes) => {
  if (changes.status === 'loading' || changes.url) controller.tabChanged(tabId).catch(() => {})
})