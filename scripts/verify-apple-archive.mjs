import { execFileSync } from 'node:child_process'
import { access, copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const packageJson = JSON.parse(await readFile(path.join(projectRoot, 'package.json'), 'utf8'))

if (process.argv.includes('--self-test')) {
  await runSelfTest()
  console.log('Apple 归档验证器自检通过。')
  process.exit(0)
}

const platform = process.argv[2]
const archiveRoot = process.argv[3] ? path.resolve(process.argv[3]) : ''
if (!['macos', 'ios'].includes(platform) || !archiveRoot) {
  throw new Error('用法：node scripts/verify-apple-archive.mjs <macos|ios> <archive.xcarchive>')
}
await verifyArchive(platform, archiveRoot)
console.log(`${platform} Apple 归档内容验证通过。`)

async function verifyArchive(platform, archiveRoot) {
  const applicationsRoot = path.join(archiveRoot, 'Products', 'Applications')
  const appNames = (await readdir(applicationsRoot)).filter((name) => name.endsWith('.app'))
  if (appNames.length !== 1) throw new Error(`Apple 归档必须且只能包含一个 App：${applicationsRoot}`)
  const appName = appNames[0]
  const appRoot = path.join(applicationsRoot, appName)
  const macOS = platform === 'macos'
  const resourcesRoot = macOS ? path.join(appRoot, 'Contents', 'Resources') : appRoot
  const infoPath = macOS ? path.join(appRoot, 'Contents', 'Info.plist') : path.join(appRoot, 'Info.plist')
  const info = readPlist(infoPath)
  const expectedBundleID = macOS
    ? process.env.APPLE_MAC_BUNDLE_IDENTIFIER ?? 'com.lishihe.random-token-studio'
    : process.env.APPLE_IOS_BUNDLE_IDENTIFIER ?? 'com.lishihe.random-token-studio.mobile'
  const expectedBuild = process.env.APPLE_BUILD_NUMBER ?? '1'

  assertEqual(info.CFBundleIdentifier, expectedBundleID, 'Bundle ID')
  assertEqual(info.CFBundleShortVersionString, packageJson.version, 'Marketing Version')
  assertEqual(`${info.CFBundleVersion ?? ''}`, expectedBuild, 'Build Number')
  if (!`${info.CFBundleExecutable ?? ''}`.trim()) throw new Error('Apple App 缺少 CFBundleExecutable')
  await access(macOS
    ? path.join(appRoot, 'Contents', 'MacOS', info.CFBundleExecutable)
    : path.join(appRoot, info.CFBundleExecutable))
  await access(path.join(resourcesRoot, 'Assets.car'))
  const privacyPath = path.join(resourcesRoot, 'PrivacyInfo.xcprivacy')
  await access(privacyPath)
  verifyPrivacy(readPlist(privacyPath))
  await access(path.join(archiveRoot, 'dSYMs', `${appName}.dSYM`, 'Contents', 'Resources', 'DWARF', appName.slice(0, -4)))

  if (macOS) {
    if (!info.CFBundleSupportedPlatforms?.includes('MacOSX')) throw new Error('macOS 归档平台声明错误')
    assertEqual(info.LSMinimumSystemVersion, '13.0', 'macOS 最低系统版本')
    await access(path.join(resourcesRoot, 'local-service.mjs'))
    await access(path.join(resourcesRoot, 'node-runtime'))
  } else {
    if (!info.CFBundleSupportedPlatforms?.includes('iPhoneOS')) throw new Error('iOS 归档平台声明错误')
    assertEqual(info.MinimumOSVersion, '16.0', 'iOS 最低系统版本')
    if (![1, 2].every((family) => info.UIDeviceFamily?.includes(family))) throw new Error('iOS 归档没有同时支持 iPhone 与 iPad')
    if (info.UIApplicationSceneManifest?.UIApplicationSupportsMultipleScenes !== true) throw new Error('iOS 归档没有启用多窗口场景')
    if (info.NSAppTransportSecurity?.NSAllowsLocalNetworking !== true) throw new Error('iOS 归档缺少局域网 ATS 能力')
  }
}

function readPlist(file) {
  const output = execFileSync('plutil', ['-convert', 'json', '-o', '-', file], { encoding: 'utf8' })
  return JSON.parse(output)
}

function verifyPrivacy(privacy) {
  if (privacy.NSPrivacyTracking !== false) throw new Error('隐私清单必须明确关闭跟踪')
  const userDefaults = privacy.NSPrivacyAccessedAPITypes?.find(
    (item) => item.NSPrivacyAccessedAPIType === 'NSPrivacyAccessedAPICategoryUserDefaults',
  )
  if (!userDefaults?.NSPrivacyAccessedAPITypeReasons?.includes('CA92.1')) {
    throw new Error('隐私清单缺少 UserDefaults CA92.1 理由')
  }
}

function assertEqual(actual, expected, label) {
  if (actual !== expected) throw new Error(`${label} 错误：应为 ${expected}，实际为 ${actual ?? 'missing'}`)
}

async function runSelfTest() {
  const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'shicai-archive-verifier-'))
  try {
    await createFixture('macos', path.join(temporaryRoot, 'Mac.xcarchive'))
    await createFixture('ios', path.join(temporaryRoot, 'Mobile.xcarchive'))
    await verifyArchive('macos', path.join(temporaryRoot, 'Mac.xcarchive'))
    await verifyArchive('ios', path.join(temporaryRoot, 'Mobile.xcarchive'))
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true })
  }
}

async function createFixture(platform, archiveRoot) {
  const macOS = platform === 'macos'
  const appName = '蓍蔡.app'
  const appRoot = path.join(archiveRoot, 'Products', 'Applications', appName)
  const resourcesRoot = macOS ? path.join(appRoot, 'Contents', 'Resources') : appRoot
  const executableRoot = macOS ? path.join(appRoot, 'Contents', 'MacOS') : appRoot
  const dSYMRoot = path.join(archiveRoot, 'dSYMs', `${appName}.dSYM`, 'Contents', 'Resources', 'DWARF')
  await Promise.all([mkdir(resourcesRoot, { recursive: true }), mkdir(executableRoot, { recursive: true }), mkdir(dSYMRoot, { recursive: true })])
  const info = {
    CFBundleIdentifier: macOS
      ? process.env.APPLE_MAC_BUNDLE_IDENTIFIER ?? 'com.lishihe.random-token-studio'
      : process.env.APPLE_IOS_BUNDLE_IDENTIFIER ?? 'com.lishihe.random-token-studio.mobile',
    CFBundleShortVersionString: packageJson.version,
    CFBundleVersion: process.env.APPLE_BUILD_NUMBER ?? '1',
    CFBundleExecutable: '蓍蔡',
    CFBundleSupportedPlatforms: [macOS ? 'MacOSX' : 'iPhoneOS'],
    ...(macOS ? { LSMinimumSystemVersion: '13.0' } : {
      MinimumOSVersion: '16.0',
      UIDeviceFamily: [1, 2],
      UIApplicationSceneManifest: { UIApplicationSupportsMultipleScenes: true },
      NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
    }),
  }
  await writeFile(macOS ? path.join(appRoot, 'Contents', 'Info.plist') : path.join(appRoot, 'Info.plist'), JSON.stringify(info))
  await Promise.all([
    writeFile(path.join(executableRoot, '蓍蔡'), ''),
    writeFile(path.join(resourcesRoot, 'Assets.car'), ''),
    writeFile(path.join(dSYMRoot, '蓍蔡'), ''),
    copyFile(path.join(projectRoot, 'apple-client', 'Resources', 'PrivacyInfo.xcprivacy'), path.join(resourcesRoot, 'PrivacyInfo.xcprivacy')),
  ])
  if (macOS) {
    await Promise.all([
      writeFile(path.join(resourcesRoot, 'local-service.mjs'), ''),
      writeFile(path.join(resourcesRoot, 'node-runtime'), ''),
    ])
  }
}
