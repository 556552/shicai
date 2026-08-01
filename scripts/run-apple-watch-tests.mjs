import { execFileSync } from 'node:child_process'
import { runXcodeTest } from './apple-native-test-support.mjs'

const devices = JSON.parse(execFileSync('xcrun', ['simctl', 'list', 'devices', 'available', '-j'], { encoding: 'utf8' })).devices
const pattern = `${process.env.APPLE_TEST_WATCH_PATTERN ?? ''}`.trim().toLowerCase()
const candidates = Object.entries(devices)
  .filter(([runtime]) => runtime.includes('SimRuntime.watchOS-'))
  .sort(([left], [right]) => compareRuntime(right, left))

let selected
for (const [runtime, runtimeDevices] of candidates) {
  const device = runtimeDevices.find((candidate) => candidate.isAvailable
    && candidate.name.includes('Apple Watch')
    && (!pattern || candidate.name.toLowerCase().includes(pattern)))
  if (device) { selected = { device, runtime }; break }
}
if (!selected) throw new Error(`当前 Xcode 没有符合条件的 Apple Watch 模拟器${pattern ? `（${pattern}）` : ''}`)

const wasBooted = selected.device.state === 'Booted'
try {
  if (!wasBooted) {
    try { execFileSync('xcrun', ['simctl', 'boot', selected.device.udid], { stdio: 'ignore' }) } catch { /* bootstatus reports the actionable failure */ }
  }
  execFileSync('xcrun', ['simctl', 'bootstatus', selected.device.udid, '-b'], { stdio: 'inherit' })
  runXcodeTest({
    scheme: 'ShicaiWatch',
    destination: `platform=watchOS Simulator,id=${selected.device.udid}`,
    label: 'watch-feedback-standard',
    deviceKey: `${selected.device.name}-${runtimeLabel(selected.runtime)}`,
    layout: 'watch-feedback',
    variant: 'standard',
  })
} finally {
  if (!wasBooted) {
    try { execFileSync('xcrun', ['simctl', 'shutdown', selected.device.udid], { stdio: 'ignore' }) } catch { /* simulator is already stopped */ }
  }
}

function compareRuntime(left, right) {
  const leftParts = runtimeVersion(left)
  const rightParts = runtimeVersion(right)
  for (let index = 0; index < Math.max(leftParts.length, rightParts.length); index += 1) {
    const difference = (leftParts[index] ?? 0) - (rightParts[index] ?? 0)
    if (difference) return difference
  }
  return 0
}

function runtimeVersion(runtime) {
  return runtime.split('SimRuntime.watchOS-')[1]?.split('-').map(Number) ?? []
}

function runtimeLabel(runtime) {
  return `watchos-${runtimeVersion(runtime).join('.')}`
}
