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
  const originalUI = new Map()
  try {
    if (!wasBooted) {
      try { execFileSync('xcrun', ['simctl', 'boot', device.udid], { stdio: 'ignore' }) } catch { /* bootstatus reports the actionable failure */ }
    }
    execFileSync('xcrun', ['simctl', 'bootstatus', device.udid, '-b'], { stdio: 'inherit' })
    // 读取可恢复的系统状态；旧 runtime 不支持的选项明确报告，避免把启动参数当作已生效证据。
    for (const option of ['appearance', 'increase_contrast', 'content_size']) {
      try {
        const value = execFileSync('xcrun', ['simctl', 'ui', device.udid, option], { encoding: 'utf8' }).trim()
        if (!value || ['unsupported', 'unknown'].includes(value)) throw new Error(value || '未返回状态')
        originalUI.set(option, value)
      } catch (error) {
        const message = `${family} 模拟器无法读取 ${option}，该系统外观未验证：${error.message}`
        if (process.env.APPLE_REQUIRE_PIXEL_BASELINES === '1' || process.env.SHICAI_REQUIRE_PIXEL_BASELINES === '1') {
          throw new Error(message)
        }
        console.warn(message)
      }
    }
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
        for (const [option, value] of [
          ['appearance', variant.startsWith('dark') ? 'dark' : 'light'],
          ['increase_contrast', variant.endsWith('high-contrast') ? 'enabled' : 'disabled'],
          // 大字号与最大字号分别对应 fixture 的 SwiftUI .accessibility2 / .accessibility5。
          ['content_size', variant === 'largest-text' ? 'accessibility-extra-extra-extra-large' : variant === 'large-text' ? 'accessibility-large' : 'large'],
        ]) {
          if (originalUI.has(option) && !setUIOption(device.udid, option, value)) {
            throw new Error(`无法验证 ${family} ${layout} ${variant} 的系统外观，停止生成该变体证据`)
          }
        }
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
    for (const [option, value] of originalUI) setUIOption(device.udid, option, value)
    try { execFileSync('xcrun', ['simctl', 'status_bar', device.udid, 'clear'], { stdio: 'ignore' }) } catch { /* unsupported on older runtimes */ }
    if (!wasBooted) {
      try { execFileSync('xcrun', ['simctl', 'shutdown', device.udid], { stdio: 'ignore' }) } catch { /* simulator is already stopped */ }
    }
  }
}

function setUIOption(deviceID, option, value) {
  try {
    execFileSync('xcrun', ['simctl', 'ui', deviceID, option, value], { stdio: 'ignore' })
    const actual = execFileSync('xcrun', ['simctl', 'ui', deviceID, option], { encoding: 'utf8' }).trim()
    if (actual !== value) throw new Error(`期望 ${value}，实际 ${actual}`)
    return true
  } catch (error) {
    console.warn(`模拟器 ${deviceID} 未确认 ${option}=${value} 生效：${error.message}`)
    return false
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
