import { execFileSync } from 'node:child_process'
import { access, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const sourceOnly = process.argv.includes('--source-only')
const packageJson = JSON.parse(await readFile(path.join(projectRoot, 'package.json'), 'utf8'))
const projectSpec = await readFile(path.join(projectRoot, 'apple-client', 'project.yml'), 'utf8')
const releaseScript = await readFile(path.join(projectRoot, 'scripts', 'build-apple-release.sh'), 'utf8')

if (!projectSpec.includes(`MARKETING_VERSION: ${packageJson.version}`)) {
  throw new Error('Apple 工程 MARKETING_VERSION 与 package.json 不一致')
}
for (const required of [
  'ENABLE_HARDENED_RUNTIME: YES',
  'TARGETED_DEVICE_FAMILY: 1,2',
  'CODE_SIGN_ENTITLEMENTS: Configuration/ShicaiMac.entitlements',
]) {
  if (!projectSpec.includes(required)) throw new Error(`Apple 工程缺少发布设置：${required}`)
}
for (const required of ['notarytool', 'stapler', 'codesign', 'xcodebuild', 'xcodegen', 'APPLE_REQUIRE_PIXEL_BASELINES=1']) {
  if (!releaseScript.includes(required)) throw new Error(`Apple 发布脚本缺少：${required}`)
}

execFileSync(process.execPath, [path.join(projectRoot, 'scripts', 'check-apple-native.mjs'), ...(sourceOnly ? [] : ['--require-xcode'])], {
  cwd: projectRoot,
  stdio: 'inherit',
})

if (!sourceOnly) {
  for (const name of [
    'APPLE_DEVELOPMENT_TEAM',
    'APPLE_MAC_SIGNING_IDENTITY',
    'APPLE_NOTARY_PROFILE',
    'APPLE_IOS_EXPORT_OPTIONS_PLIST',
  ]) {
    if (!`${process.env[name] ?? ''}`.trim()) throw new Error(`Apple 发布环境缺少 ${name}`)
  }
  await access(path.resolve(process.env.APPLE_IOS_EXPORT_OPTIONS_PLIST))
  execFileSync('xcodegen', ['--version'], { stdio: 'inherit' })
  execFileSync('xcodebuild', ['-version'], { stdio: 'inherit' })
}

console.log(sourceOnly ? 'Apple 发布源码门禁通过。' : 'Apple 发布环境与源码门禁通过。')
