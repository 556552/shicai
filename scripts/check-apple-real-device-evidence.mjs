import { readFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'

const path = process.env.APPLE_REAL_DEVICE_EVIDENCE_PATH
if (!path) throw new Error('正式 Apple 发布缺少 APPLE_REAL_DEVICE_EVIDENCE_PATH')
const evidence = JSON.parse(await readFile(path, 'utf8'))
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
if (evidence.version !== 1 || evidence.commit !== commit) {
  throw new Error('真实设备证据版本或提交 SHA 与当前发布不一致')
}
if (!evidence.signedBy || !evidence.reviewedBy || evidence.signedBy === evidence.reviewedBy) {
  throw new Error('真实设备证据必须由不同的执行人与复核人签署')
}
if (!Number.isFinite(Date.parse(evidence.testedAt ?? ''))) throw new Error('真实设备证据缺少有效测试时间')
const requiredDevices = [
  'iphone-small', 'iphone-mainstream', 'iphone-max', 'ipad-11', 'ipad-13',
  'watch-small', 'watch-large', 'mac-current', 'mac-n-1',
]
const requiredScenarios = [
  'install-upgrade-reinstall', 'capture-result-verification', 'notification-actions',
  'airplane-mode', 'iphone-unavailable', 'watch-independent-network', 'server-restart',
  'token-expired-revoked', 'low-power', 'concurrent-outbox', 'offline-24h-recovery',
  'voiceover', 'dynamic-type', 'testflight-install', 'web-push-retry-budget',
  'localization-en', 'data-export-delete-restore', 'large-history-20000', 'backup-restore',
]
const passed = (entries) => new Set((Array.isArray(entries) ? entries : [])
  .filter((entry) => entry?.status === 'passed' && entry?.evidence)
  .map((entry) => entry.id))
const devices = passed(evidence.devices)
const scenarios = passed(evidence.scenarios)
const missing = [
  ...requiredDevices.filter((id) => !devices.has(id)).map((id) => `device:${id}`),
  ...requiredScenarios.filter((id) => !scenarios.has(id)).map((id) => `scenario:${id}`),
]
if (missing.length) throw new Error(`真实设备证据未通过：${missing.join(', ')}`)
console.log(`Apple 真实设备证据通过：${requiredDevices.length} 类设备，${requiredScenarios.length} 个场景。`)
