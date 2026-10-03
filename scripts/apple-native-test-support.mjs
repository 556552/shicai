import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const appleRoot = path.join(projectRoot, 'apple-client')
export const variants = `${process.env.APPLE_UI_TEST_VARIANTS ?? 'standard,dark'}`
  .split(',')
  .map((value) => value.trim().toLowerCase())
  .filter((value, index, values) => value && values.indexOf(value) === index)

for (const variant of variants) {
  if (!['standard', 'dark', 'dark-high-contrast', 'high-contrast', 'reduced-transparency', 'reduced-motion', 'large-text', 'largest-text'].includes(variant)) {
    throw new Error(`不支持的 Apple UI 变体：${variant}`)
  }
}

const runIdentifier = process.env.APPLE_TEST_RUN_ID
  ?? `${new Date().toISOString().replaceAll(/[:.]/g, '-')}-${process.pid}`
const resultRoot = path.resolve(
  process.env.APPLE_TEST_RESULT_DIR ?? path.join(projectRoot, 'build', 'apple-test-results', runIdentifier),
)
let resultIndex = 0

export function runXcodeTest({ scheme, destination, label, deviceKey, layout = 'default', variant, onlyTesting }) {
  mkdirSync(resultRoot, { recursive: true })
  const resultBundle = path.join(resultRoot, `${String(++resultIndex).padStart(2, '0')}-${slug(label)}.xcresult`)
  const argumentsList = [
    '-project', 'ShicaiApple.xcodeproj',
    '-scheme', scheme,
    '-configuration', 'Debug',
    '-destination', destination,
    '-resultBundlePath', resultBundle,
    'CODE_SIGNING_ALLOWED=NO',
  ]
  if (onlyTesting) argumentsList.push(`-only-testing:${onlyTesting}`)
  argumentsList.push('test')
  const testEnvironment = {
    ...process.env,
    SHICAI_PIXEL_BASELINE_DEVICE: slug(deviceKey),
    SHICAI_PIXEL_BASELINE_LAYOUT: slug(layout),
    SHICAI_PIXEL_BASELINE_VARIANT: variant,
    SHICAI_REQUIRE_PIXEL_BASELINES: process.env.APPLE_REQUIRE_PIXEL_BASELINES === '1' || process.env.SHICAI_REQUIRE_PIXEL_BASELINES === '1' ? '1' : '0',
    SHICAI_RECORD_PIXEL_BASELINES: process.env.APPLE_RECORD_PIXEL_BASELINES === '1' || process.env.SHICAI_RECORD_PIXEL_BASELINES === '1' ? '1' : '0',
  }
  console.log(`运行 Apple 原生测试：${label}`)
  execFileSync('xcodebuild', argumentsList, {
    cwd: appleRoot,
    stdio: 'inherit',
    env: {
      ...testEnvironment,
      // xcodebuild 仅将 TEST_RUNNER_ 前缀变量传入 runner，测试进程读取时前缀会被移除。
      ...Object.fromEntries(Object.entries(testEnvironment)
        .filter(([name]) => name.startsWith('SHICAI_'))
        .map(([name, value]) => [`TEST_RUNNER_${name}`, value])),
    },
  })
}

export function slug(value) {
  return `${value}`.toLowerCase().replaceAll(/[^a-z0-9.-]+/g, '-').replaceAll(/^-|-$/g, '')
}
