import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const appleRoot = path.join(projectRoot, 'apple-client')
const devices = JSON.parse(execFileSync('xcrun', ['simctl', 'list', 'devices', 'available', '-j'], { encoding: 'utf8' })).devices
const available = Object.values(devices).flat().filter((device) => device.isAvailable)
const targets = [
  ['iPhone', available.find((device) => device.name.includes('iPhone'))],
  ['iPad', available.find((device) => device.name.includes('iPad'))],
]

for (const [family, device] of targets) {
  if (!device?.udid) throw new Error(`当前 Xcode 没有可用的 ${family} 模拟器`)
  console.log(`运行 ${family} 原生测试：${device.name} (${device.udid})`)
  execFileSync('xcodebuild', [
    '-project', 'ShicaiApple.xcodeproj',
    '-scheme', 'ShicaiMobile',
    '-configuration', 'Debug',
    '-destination', `platform=iOS Simulator,id=${device.udid}`,
    'CODE_SIGNING_ALLOWED=NO',
    'test',
  ], { cwd: appleRoot, stdio: 'inherit' })
}
