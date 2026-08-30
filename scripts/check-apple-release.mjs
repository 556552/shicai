import { execFileSync } from 'node:child_process'
import { access, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const sourceOnly = process.argv.includes('--source-only')
const packageJson = JSON.parse(await readFile(path.join(projectRoot, 'package.json'), 'utf8'))
const projectSpec = await readFile(path.join(projectRoot, 'apple-client', 'project.yml'), 'utf8')
const releaseScript = await readFile(path.join(projectRoot, 'scripts', 'build-apple-release.sh'), 'utf8')
const runtimeConfig = JSON.parse(await readFile(path.join(projectRoot, 'apple-client', 'Configuration', 'node-runtime.json'), 'utf8'))
const macEntitlements = await readFile(path.join(projectRoot, 'apple-client', 'Configuration', 'ShicaiMac.entitlements'), 'utf8')
const nodeEntitlements = await readFile(path.join(projectRoot, 'apple-client', 'Configuration', 'ShicaiNode.entitlements'), 'utf8')
const releaseWorkflow = await readFile(path.join(projectRoot, '.github', 'workflows', 'apple-native-release.yml'), 'utf8')
const releaseManifestWriter = await readFile(path.join(projectRoot, 'scripts', 'write-apple-release-manifest.mjs'), 'utf8')

if (!projectSpec.includes(`MARKETING_VERSION: ${packageJson.version}`)) {
  throw new Error('Apple 工程 MARKETING_VERSION 与 package.json 不一致')
}
for (const required of [
  'ENABLE_HARDENED_RUNTIME: YES',
  'TARGETED_DEVICE_FAMILY: 1,2',
  'CODE_SIGN_ENTITLEMENTS: Configuration/ShicaiMac.entitlements',
  'CODE_SIGN_ENTITLEMENTS: Configuration/ShicaiMobile.entitlements',
  'CODE_SIGN_ENTITLEMENTS: Configuration/ShicaiWatch.entitlements',
  'CODE_SIGN_ENTITLEMENTS: Configuration/ShicaiWatchWidget.entitlements',
]) {
  if (!projectSpec.includes(required)) throw new Error(`Apple 工程缺少发布设置：${required}`)
}
for (const required of ['notarytool', 'stapler', 'codesign', 'xcodebuild', 'xcodegen', 'APPLE_REQUIRE_PIXEL_BASELINES=1', 'run-apple-watch-tests.mjs', 'verify-apple-archive.mjs', 'CURRENT_PROJECT_VERSION="$APPLE_BUILD_NUMBER"', 'IPA_VERIFY_ROOT', 'EXPORTED_MOBILE_APP/PrivacyInfo.xcprivacy', 'AppleNativeTestEvidence.tar.gz', 'apple-pixel-approval-manifest.json', 'APPLE_TEST_EVIDENCE_ROOT', 'APPLE_PIXEL_BASELINE_ROOT']) {
  if (!releaseScript.includes(required)) throw new Error(`Apple 发布脚本缺少：${required}`)
}
if (releaseScript.includes('APPLE_RELEASE_UI_VARIANTS')) {
  throw new Error('Apple 正式发布的视觉测试矩阵不得通过环境变量缩减')
}
if (!releaseScript.includes('RELEASE_UI_VARIANTS="standard,dark,high-contrast,reduced-transparency,reduced-motion,large-text"')) {
  throw new Error('Apple 正式发布必须固定执行完整视觉测试矩阵')
}
for (const architecture of ['arm64', 'x64']) {
  const artifact = runtimeConfig.artifacts?.[architecture]
  if (!/^[a-f0-9]{64}$/.test(`${artifact?.sha256 ?? ''}`)) throw new Error(`Apple Node runtime 缺少有效的 ${architecture} SHA-256`)
  if (artifact.file !== `node-v${runtimeConfig.version}-darwin-${architecture}.tar.xz`) {
    throw new Error(`Apple Node runtime ${architecture} 文件名与固定版本不一致`)
  }
}
for (const required of ['prepare-apple-node-runtime.mjs', 'lipo "$NODE_RUNTIME" -verify_arch arm64 x86_64', '--output-format json', '--entitlements Configuration/ShicaiMac.entitlements', '--entitlements Configuration/ShicaiNode.entitlements']) {
  if (!releaseScript.includes(required)) throw new Error(`Apple 发布链缺少可验证步骤：${required}`)
}
for (const required of ['ONNX_NATIVE_ROOT=', "-name '*.node'", "-name '*.dylib'", '-print0', '--sign "$APPLE_MAC_SIGNING_IDENTITY" "$native_code"', 'codesign --verify --strict --verbose=2 "$native_code"', 'ONNX_NATIVE_COUNT']) {
  if (!releaseScript.includes(required)) throw new Error(`Apple ONNX 原生代码签名链缺少：${required}`)
}
if (`${macEntitlements}\n${nodeEntitlements}`.includes('com.apple.security.cs.disable-library-validation')) {
  throw new Error('macOS 发布不得通过关闭 Library Validation 绕过原生代码签名')
}
for (const secret of [
  'APPLE_DEVELOPMENT_TEAM',
  'APPLE_MAC_CERTIFICATE_P12',
  'APPLE_IOS_CERTIFICATE_P12',
  'APPLE_IOS_PROVISIONING_PROFILE',
  'APPLE_WATCH_PROVISIONING_PROFILE',
  'APPLE_WATCH_WIDGET_PROVISIONING_PROFILE',
  'APPLE_IOS_EXPORT_OPTIONS',
  'APPLE_NOTARY_KEY_P8',
  'APPLE_CONNECT_KEY_P8',
  'APPLE_CONNECT_KEY_ID',
  'APPLE_CONNECT_ISSUER_ID',
]) {
  if (!releaseWorkflow.includes(`secrets.${secret}`)) throw new Error(`Apple 原生发布工作流缺少 ${secret}`)
}
for (const required of ['environment: apple-production', 'npm run release:apple', 'attest-build-provenance@', 'APPLE_BUILD_NUMBER: ${{ github.run_number }}', 'upload_to_testflight:', 'xcrun altool --validate-app', 'xcrun altool --upload-app']) {
  if (!releaseWorkflow.includes(required)) throw new Error(`Apple 原生发布工作流缺少：${required}`)
}
if (!releaseWorkflow.includes(`node-version: ${runtimeConfig.version}`)) throw new Error('Apple 原生发布 Node 版本与内嵌 runtime 不一致')
for (const required of ['shicai-apple-release-v3', 'APPLE_BUILD_NUMBER', 'products:', 'deviceFamilies', 'embeddedWatchApp', 'testResults:', 'pixelBaselines:', 'resultBundles', 'approvedBaselineCount', 'requiredLayouts', 'requiredVariants', 'requiredScreens']) {
  if (!releaseManifestWriter.includes(required)) throw new Error(`Apple 发布清单缺少：${required}`)
}

execFileSync(process.execPath, [path.join(projectRoot, 'scripts', 'write-apple-release-manifest.mjs'), '--self-test'], {
  cwd: projectRoot,
  stdio: 'inherit',
})

execFileSync(process.execPath, [path.join(projectRoot, 'scripts', 'verify-apple-archive.mjs'), '--self-test'], {
  cwd: projectRoot,
  stdio: 'inherit',
})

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
