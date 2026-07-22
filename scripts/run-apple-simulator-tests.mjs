import { execFileSync } from 'node:child_process'
import { runXcodeTest, slug, variants } from './apple-native-test-support.mjs'

const devices = JSON.parse(execFileSync('xcrun', ['simctl', 'list', 'devices', 'available', '-j'], { encoding: 'utf8' })).devices
const runtimes = Object.entries(devices)
  .filter(([runtime]) => runtime.includes('SimRuntime.iOS-'))
  .sort(([left], [right]) => compareRuntime(right, left))
const configuredPatterns = {
  iPhone: process.env.APPLE_TEST_IPHONE_PATTERN,
  iPad: process.env.APPLE_TEST_IPAD_PATTERN,
}
const targets = [
  selectDevice('iPhone'),
  selectDevice('iPad'),
]

for (const { family, runtime, device, wasBooted } of targets) {
  try {
    if (!wasBooted) {
      try { execFileSync('xcrun', ['simctl', 'boot', device.udid], { stdio: 'ignore' }) } catch { /* bootstatus reports the actionable failure */ }
    }
    execFileSync('xcrun', ['simctl', 'bootstatus', device.udid, '-b'], { stdio: 'inherit' })
    try {
      execFileSync('xcrun', [
        'simctl', 'status_bar', device.udid, 'override',
        '--time', '09:41', '--batteryState', 'charged', '--batteryLevel', '100',
      ], { stdio: 'ignore' })
    } catch {
      console.warn(`${family} 模拟器不支持状态栏固定，页面元素截图仍会排除系统状态栏。`)
    }
    const deviceKey = `${device.name}-${runtimeLabel(runtime)}`
    const layouts = family === 'iPhone'
      ? ['iphone-portrait', 'iphone-landscape']
      : ['ipad-regular-landscape', 'ipad-compact-landscape']
    for (const [layoutIndex, layout] of layouts.entries()) {
      for (const [variantIndex, variant] of variants.entries()) {
        runXcodeTest({
          scheme: 'ShicaiMobile',
          destination: `platform=iOS Simulator,id=${device.udid}`,
          label: `${family}-${slug(device.name)}-${layout}-${variant}`,
          deviceKey,
          layout,
          variant,
          onlyTesting: layoutIndex === 0 && variantIndex === 0
            ? undefined
            : 'ShicaiMobileUITests/ShicaiAppleUITests/testCoreWorkspaceScreensProduceNativeEvidence',
        })
      }
    }
  } finally {
    try { execFileSync('xcrun', ['simctl', 'status_bar', device.udid, 'clear'], { stdio: 'ignore' }) } catch { /* unsupported on older runtimes */ }
    if (!wasBooted) {
      try { execFileSync('xcrun', ['simctl', 'shutdown', device.udid], { stdio: 'ignore' }) } catch { /* simulator is already stopped */ }
    }
  }
}

function selectDevice(family) {
  const pattern = configuredPatterns[family]?.toLowerCase()
  for (const [runtime, runtimeDevices] of runtimes) {
    const available = runtimeDevices.filter((device) => device.isAvailable && device.name.includes(family))
    const device = pattern
      ? available.find((candidate) => candidate.name.toLowerCase().includes(pattern))
      : available[0]
    if (device) return { family, runtime, device, wasBooted: device.state === 'Booted' }
  }
  throw new Error(`当前 Xcode 没有符合条件的 ${family} 模拟器${pattern ? `（${pattern}）` : ''}`)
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
  return runtime.split('SimRuntime.iOS-')[1]?.split('-').map(Number) ?? []
}

function runtimeLabel(runtime) {
  return `ios-${runtimeVersion(runtime).join('.')}`
}
