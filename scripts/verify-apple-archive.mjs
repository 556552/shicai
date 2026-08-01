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
    const watchRoot = await onlyBundle(path.join(appRoot, 'Watch'), '.app', 'iOS 归档必须内嵌一个 Apple Watch App')
    const watchInfo = readPlist(path.join(watchRoot, 'Info.plist'))
    assertEqual(watchInfo.CFBundleIdentifier, 'com.lishihe.random-token-studio.mobile.watch', 'watchOS Bundle ID')
    assertEqual(watchInfo.WKCompanionAppBundleIdentifier, expectedBundleID, 'watchOS Companion Bundle ID')
    assertEqual(watchInfo.MinimumOSVersion, '10.0', 'watchOS 最低系统版本')
    if (!watchInfo.CFBundleSupportedPlatforms?.includes('WatchOS')) throw new Error('watchOS 归档平台声明错误')
    await access(path.join(watchRoot, watchInfo.CFBundleExecutable))
    await access(path.join(watchRoot, 'Assets.car'))
    verifyPrivacy(readPlist(path.join(watchRoot, 'PrivacyInfo.xcprivacy')))
    const widgetRoot = await onlyBundle(path.join(watchRoot, 'PlugIns'), '.appex', 'Apple Watch App 必须内嵌反馈复杂功能组件')
    const widgetInfo = readPlist(path.join(widgetRoot, 'Info.plist'))
    assertEqual(widgetInfo.CFBundleIdentifier, 'com.lishihe.random-token-studio.mobile.watch.widget', 'watchOS Widget Bundle ID')
    assertEqual(widgetInfo.NSExtension?.NSExtensionPointIdentifier, 'com.apple.widgetkit-extension', 'watchOS Widget 扩展点')
    await access(path.join(widgetRoot, widgetInfo.CFBundleExecutable))
    verifyPrivacy(readPlist(path.join(widgetRoot, 'PrivacyInfo.xcprivacy')))
    for (const executable of [watchInfo.CFBundleExecutable, widgetInfo.CFBundleExecutable]) {
      await access(path.join(archiveRoot, 'dSYMs', `${executable}.app.dSYM`, 'Contents', 'Resources', 'DWARF', executable))
        .catch(async () => access(path.join(archiveRoot, 'dSYMs', `${executable}.appex.dSYM`, 'Contents', 'Resources', 'DWARF', executable)))
    }
  }
}

async function onlyBundle(root, extension, message) {
  const names = (await readdir(root)).filter((name) => name.endsWith(extension))
  if (names.length !== 1) throw new Error(`${message}：${root}`)
  return path.join(root, names[0])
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
  } else {
    const watchName = '蓍蔡反馈'
    const watchRoot = path.join(appRoot, 'Watch', `${watchName}.app`)
    const widgetName = '蓍蔡反馈组件'
    const widgetRoot = path.join(watchRoot, 'PlugIns', `${widgetName}.appex`)
    await Promise.all([mkdir(watchRoot, { recursive: true }), mkdir(widgetRoot, { recursive: true })])
    await Promise.all([
      writeFile(path.join(watchRoot, 'Info.plist'), JSON.stringify({
        CFBundleExecutable: watchName,
        CFBundleIdentifier: 'com.lishihe.random-token-studio.mobile.watch',
        CFBundleSupportedPlatforms: ['WatchOS'],
        MinimumOSVersion: '10.0',
        WKCompanionAppBundleIdentifier: process.env.APPLE_IOS_BUNDLE_IDENTIFIER ?? 'com.lishihe.random-token-studio.mobile',
      })),
      writeFile(path.join(watchRoot, watchName), ''),
      writeFile(path.join(watchRoot, 'Assets.car'), ''),
      copyFile(path.join(projectRoot, 'apple-client', 'Resources', 'PrivacyInfo.xcprivacy'), path.join(watchRoot, 'PrivacyInfo.xcprivacy')),
      writeFile(path.join(widgetRoot, 'Info.plist'), JSON.stringify({
        CFBundleExecutable: widgetName,
        CFBundleIdentifier: 'com.lishihe.random-token-studio.mobile.watch.widget',
        NSExtension: { NSExtensionPointIdentifier: 'com.apple.widgetkit-extension' },
      })),
      writeFile(path.join(widgetRoot, widgetName), ''),
      copyFile(path.join(projectRoot, 'apple-client', 'Resources', 'PrivacyInfo.xcprivacy'), path.join(widgetRoot, 'PrivacyInfo.xcprivacy')),
    ])
    for (const [bundleName, executable] of [[`${watchName}.app`, watchName], [`${widgetName}.appex`, widgetName]]) {
      const dwarfRoot = path.join(archiveRoot, 'dSYMs', `${bundleName}.dSYM`, 'Contents', 'Resources', 'DWARF')
      await mkdir(dwarfRoot, { recursive: true })
      await writeFile(path.join(dwarfRoot, executable), '')
    }
  }
}
