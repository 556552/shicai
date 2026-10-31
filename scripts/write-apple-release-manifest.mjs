import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const packageJson = JSON.parse(await readFile(path.join(projectRoot, 'package.json'), 'utf8'))
const requiredLayouts = ['iphone-portrait', 'iphone-landscape', 'ipad-regular-landscape', 'ipad-compact-landscape', 'window-1280x820']
const requiredVariants = ['standard', 'dark', 'high-contrast', 'reduced-transparency', 'reduced-motion', 'large-text']
// 发布证据覆盖全部原生顶层页面，编号与 ShicaiAppleUITests 的实际截图顺序一致。
const requiredScreens = ['01-generator', '02-materials', '03-quotes', '04-history', '05-memory', '06-imports', '07-backgrounds', '08-bazi', '09-settings', '10-feedback']

await validateCoreScreenCoverage()

if (process.argv.includes('--self-test')) {
  await runSelfTest()
  console.log('Apple 发布清单写入器自检通过。')
  process.exit(0)
}

if (!process.argv[2]) throw new Error('请提供 Apple 发布产物目录')
for (const name of [
  'APPLE_NOTARY_RESULT_PATH',
  'APPLE_TEST_EVIDENCE_ROOT',
  'APPLE_TEST_EVIDENCE_ARCHIVE',
  'APPLE_PIXEL_BASELINE_ROOT',
  'APPLE_PIXEL_APPROVAL_MANIFEST',
]) {
  if (!`${process.env[name] ?? ''}`.trim()) throw new Error(`请提供 ${name}`)
}

await writeManifest({
  outputDirectory: path.resolve(process.argv[2]),
  notaryResultPath: path.resolve(process.env.APPLE_NOTARY_RESULT_PATH),
  testEvidenceRoot: path.resolve(process.env.APPLE_TEST_EVIDENCE_ROOT),
  testEvidenceArchive: path.resolve(process.env.APPLE_TEST_EVIDENCE_ARCHIVE),
  pixelBaselineRoot: path.resolve(process.env.APPLE_PIXEL_BASELINE_ROOT),
  pixelApprovalManifest: path.resolve(process.env.APPLE_PIXEL_APPROVAL_MANIFEST),
  buildNumber: `${process.env.APPLE_BUILD_NUMBER ?? ''}`,
  commit: process.env.GITHUB_SHA ?? runEnvironment('GIT_COMMIT') ?? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
})

async function writeManifest(configuration) {
  const {
    outputDirectory,
    notaryResultPath,
    testEvidenceRoot,
    testEvidenceArchive,
    pixelBaselineRoot,
    pixelApprovalManifest,
    buildNumber,
    commit,
  } = configuration
  if (!/^[1-9][0-9]*$/.test(buildNumber)) throw new Error('Apple 发布清单缺少有效 APPLE_BUILD_NUMBER')
  if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error('Apple 发布清单缺少有效提交 SHA')
  assertInside(outputDirectory, testEvidenceArchive, '测试证据归档')
  assertInside(outputDirectory, pixelApprovalManifest, '像素批准清单')

  const notaryResult = JSON.parse(await readFile(notaryResultPath, 'utf8'))
  if (notaryResult.status !== 'Accepted' || !notaryResult.id) {
    throw new Error('Apple 公证结果不是 Accepted 或缺少提交 ID')
  }

  const files = await collectFiles(outputDirectory)
  const macProducts = files.filter((file) => path.basename(file) === 'ShicaiMac.zip')
  const mobileProducts = files.filter((file) => file.toLowerCase().endsWith('.ipa'))
  if (macProducts.length !== 1) throw new Error('Apple 发布必须且只能包含一个 ShicaiMac.zip')
  if (mobileProducts.length !== 1) throw new Error('Apple 发布必须且只能包含一个 IPA')
  const artifacts = await Promise.all([
    artifactRecord(outputDirectory, macProducts[0], 'macos'),
    artifactRecord(outputDirectory, mobileProducts[0], 'ios'),
  ])

  const resultBundles = await collectResultBundles(testEvidenceRoot)
  const testCoverage = validateTestResultMatrix(resultBundles)
  const testEvidence = await artifactRecord(outputDirectory, testEvidenceArchive, 'test-evidence')
  testEvidence.resultBundles = resultBundles.map((bundle) => path.relative(testEvidenceRoot, bundle))
  testEvidence.matrix = testCoverage

  const approvalContent = await readFile(pixelApprovalManifest)
  const approvalManifest = JSON.parse(approvalContent.toString('utf8'))
  const pixelCoverage = await validatePixelApprovalManifest(approvalManifest, pixelBaselineRoot)
  const pixelEvidence = {
    file: path.relative(outputDirectory, pixelApprovalManifest),
    bytes: approvalContent.length,
    sha256: createHash('sha256').update(approvalContent).digest('hex'),
    approvedBaselineCount: approvalManifest.approvals.length,
    ...pixelCoverage,
  }

  const manifest = {
    schemaVersion: 'shicai-apple-release-v3',
    commit,
    generatedAt: new Date().toISOString(),
    notarization: {
      accepted: true,
      id: notaryResult.id,
      status: notaryResult.status,
    },
    products: {
      macos: {
        bundleIdentifier: process.env.APPLE_MAC_BUNDLE_IDENTIFIER ?? 'com.lishihe.random-token-studio',
        marketingVersion: packageJson.version,
        buildNumber,
        minimumSystemVersion: '13.0',
      },
      ios: {
        bundleIdentifier: process.env.APPLE_IOS_BUNDLE_IDENTIFIER ?? 'com.lishihe.random-token-studio.mobile',
        marketingVersion: packageJson.version,
        buildNumber,
        minimumSystemVersion: '16.0',
        deviceFamilies: ['iPhone', 'iPad'],
        embeddedWatchApp: {
          bundleIdentifier: 'com.lishihe.random-token-studio.mobile.watch',
          minimumSystemVersion: '10.0',
          widgetBundleIdentifier: 'com.lishihe.random-token-studio.mobile.watch.widget',
        },
      },
    },
    artifacts,
    evidence: {
      testResults: testEvidence,
      pixelBaselines: pixelEvidence,
    },
  }
  await writeFile(path.join(outputDirectory, 'release-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  return manifest
}

async function artifactRecord(outputDirectory, file, platform) {
  const metadata = await stat(file)
  return {
    file: path.relative(outputDirectory, file),
    platform,
    bytes: metadata.size,
    sha256: await fileHash(file),
  }
}

function validateTestResultMatrix(resultBundles) {
  const names = resultBundles.map((bundle) => path.basename(bundle))
  const expected = []
  expected.push({ family: 'watch', layout: 'watch-feedback', variant: 'standard', exactName: 'watch-feedback-standard.xcresult' })
  for (const variant of requiredVariants) {
    expected.push({ family: 'macos', layout: 'window-1280x820', variant, exactName: `macos-${variant}.xcresult` })
    for (const layout of requiredLayouts.filter((value) => value.startsWith('iphone-'))) {
      expected.push({ family: 'iphone', layout, variant, suffix: `-${layout}-${variant}.xcresult` })
    }
    for (const layout of requiredLayouts.filter((value) => value.startsWith('ipad-'))) {
      expected.push({ family: 'ipad', layout, variant, suffix: `-${layout}-${variant}.xcresult` })
    }
  }
  if (!resultBundles.length) throw new Error('Apple 发布缺少 .xcresult 测试证据')
  for (const requirement of expected) {
    const matches = names.filter((name) => requirement.exactName
      ? name === requirement.exactName
      : name.startsWith(`${requirement.family}-`) && name.endsWith(requirement.suffix))
    if (matches.length !== 1) {
      throw new Error(`Apple 发布测试证据缺少唯一组合：${requirement.family}/${requirement.layout}/${requirement.variant}`)
    }
  }
  if (resultBundles.length !== expected.length) {
    throw new Error(`Apple 发布测试证据应为 ${expected.length} 个 .xcresult，实际为 ${resultBundles.length}`)
  }
  return {
    resultBundleCount: resultBundles.length,
    layouts: requiredLayouts,
    variants: requiredVariants,
  }
}

async function validatePixelApprovalManifest(manifest, baselineRoot) {
  if (manifest?.schemaVersion !== 1 || !Array.isArray(manifest.approvals) || !manifest.approvals.length) {
    throw new Error('Apple 发布缺少有效像素批准清单')
  }
  const devices = new Set()
  const layouts = new Set()
  const variants = new Set()
  const screens = new Set()
  const sourceCommits = new Set()
  const xcodeVersions = new Set()
  const keys = new Set()
  const approvedFiles = []
  const layoutDevices = new Map(requiredLayouts.map((layout) => [layout, new Set()]))
  for (const approval of manifest.approvals) {
    const parts = `${approval?.key ?? ''}`.split('__')
    if (parts.length !== 4
      || !/^[a-z0-9_.-]+$/.test(`${approval?.key ?? ''}`)
      || approval.file !== `${approval.key}.png`
      || !/^[a-f0-9]{64}$/.test(`${approval?.sha256 ?? ''}`)
      || !/^[a-f0-9]{40}$/.test(`${approval?.sourceCommit ?? ''}`)
      || !`${approval?.approvedAt ?? ''}`.trim()
      || !`${approval?.reviewer ?? ''}`.trim()
      || !`${approval?.note ?? ''}`.trim()
      || !`${approval?.sourceXcodeVersion ?? ''}`.trim()
      || keys.has(approval.key)) {
      throw new Error(`Apple 像素批准记录无效：${approval?.key ?? 'unknown'}`)
    }
    const baselineFile = resolveInside(baselineRoot, approval.file, '像素基线')
    if (await fileHash(baselineFile) !== approval.sha256) {
      throw new Error(`Apple 像素基线哈希与批准记录不一致：${approval.file}`)
    }
    keys.add(approval.key)
    approvedFiles.push(approval.file)
    devices.add(parts[0])
    layouts.add(parts[1])
    variants.add(parts[2])
    screens.add(parts[3])
    layoutDevices.get(parts[1])?.add(parts[0])
    sourceCommits.add(approval.sourceCommit)
    xcodeVersions.add(approval.sourceXcodeVersion)
  }
  const baselineEntries = await readdir(baselineRoot, { withFileTypes: true })
  const baselineFiles = baselineEntries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.png'))
    .map((entry) => entry.name)
    .sort()
  if (approvedFiles.sort().join('\n') !== baselineFiles.join('\n')) {
    throw new Error('Apple 像素基线文件与发布批准清单不完全一致')
  }
  assertExactSet(layouts, requiredLayouts, '布局')
  assertExactSet(variants, requiredVariants, '外观与辅助功能变体')
  assertExactSet(screens, requiredScreens, '核心页面')
  for (const layout of requiredLayouts) {
    const layoutDeviceSet = layoutDevices.get(layout)
    if (layoutDeviceSet?.size !== 1) throw new Error(`Apple 像素基线布局必须绑定唯一设备：${layout}`)
    const device = [...layoutDeviceSet][0]
    for (const variant of requiredVariants) {
      for (const screen of requiredScreens) {
        const key = `${device}__${layout}__${variant}__${screen}`
        if (!keys.has(key)) throw new Error(`Apple 像素基线矩阵缺少：${key}`)
      }
    }
  }
  if ([...layoutDevices.get('iphone-portrait')][0] !== [...layoutDevices.get('iphone-landscape')][0]) {
    throw new Error('Apple iPhone 纵横屏像素基线设备不一致')
  }
  if ([...layoutDevices.get('ipad-regular-landscape')][0] !== [...layoutDevices.get('ipad-compact-landscape')][0]) {
    throw new Error('Apple iPad 常规与紧凑布局像素基线设备不一致')
  }
  const expectedBaselineCount = requiredLayouts.length * requiredVariants.length * requiredScreens.length
  if (manifest.approvals.length !== expectedBaselineCount) {
    throw new Error(`Apple 像素基线应为 ${expectedBaselineCount} 张，实际为 ${manifest.approvals.length}`)
  }
  if (sourceCommits.size !== 1 || xcodeVersions.size !== 1) {
    throw new Error('Apple 像素基线必须来自同一提交与 Xcode 版本')
  }
  return {
    devices: [...devices].sort(),
    layouts: [...layouts].sort(),
    variants: [...variants].sort(),
    screens: [...screens].sort(),
    sourceCommits: [...sourceCommits].sort(),
    xcodeVersions: [...xcodeVersions].sort(),
  }
}

function assertExactSet(actual, expected, label) {
  const actualValues = [...actual].sort()
  const expectedValues = [...expected].sort()
  if (actualValues.join('\n') !== expectedValues.join('\n')) {
    throw new Error(`Apple 像素基线${label}覆盖不完整：${actualValues.join(', ') || '无'}`)
  }
}

function resolveInside(root, relativePath, label) {
  const resolved = path.resolve(root, relativePath)
  if (resolved === root || !resolved.startsWith(`${root}${path.sep}`)) throw new Error(`${label}路径越界：${relativePath}`)
  return resolved
}

async function fileHash(file) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

function assertInside(root, candidate, label) {
  const relative = path.relative(root, candidate)
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`${label}必须位于发布导出目录内`)
  }
}

async function collectFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const child = path.join(directory, entry.name)
    if (entry.isDirectory()) files.push(...await collectFiles(child))
    else if (entry.isFile()) files.push(child)
  }
  return files
}

async function collectResultBundles(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const bundles = []
  for (const entry of entries) {
    const child = path.join(directory, entry.name)
    if (entry.isDirectory() && entry.name.endsWith('.xcresult')) bundles.push(child)
    else if (entry.isDirectory()) bundles.push(...await collectResultBundles(child))
  }
  return bundles.sort()
}

async function validateCoreScreenCoverage() {
  const [models, uiTests] = await Promise.all([
    readFile(path.join(projectRoot, 'apple-client/Sources/ShicaiAppleUI/WorkspaceModels.swift'), 'utf8'),
    readFile(path.join(projectRoot, 'apple-client/UITests/ShicaiAppleUITests.swift'), 'utf8'),
  ])
  const sections = models.match(/public enum WorkspaceSection[^{]*\{([\s\S]*?)public var id/)?.[1] ?? ''
  const pages = [...sections.matchAll(/^ {4}case (\w+)$/gm)].map((match) => match[1])
  const fixtures = uiTests.match(/private let sections = \[([\s\S]*?)\]/)?.[1] ?? ''
  const testedPages = [...fixtures.matchAll(/\("(\w+)",/g)].map((match) => match[1])
  assertExactSet(testedPages, pages, '原生顶层页面与 UI 测试')
  assertExactSet(requiredScreens, testedPages.map((page, index) => `${String(index + 1).padStart(2, '0')}-${page}`), '原生页面截图与发布证据')
}

async function runSelfTest() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'shicai-release-manifest-'))
  const output = path.join(root, 'export')
  const evidenceRoot = path.join(root, 'apple-test-results')
  const baselineRoot = path.join(root, 'Baselines')
  const approvalPath = path.join(output, 'apple-pixel-approval-manifest.json')
  const evidenceArchive = path.join(output, 'AppleNativeTestEvidence.tar.gz')
  try {
    await Promise.all([
      mkdir(path.join(output, 'mobile'), { recursive: true }),
      mkdir(evidenceRoot, { recursive: true }),
      mkdir(baselineRoot, { recursive: true }),
    ])
    await createResultFixtures(evidenceRoot)
    const approvalManifest = await createPixelFixtures(baselineRoot)
    const approvalContent = `${JSON.stringify(approvalManifest, null, 2)}\n`
    await Promise.all([
      writeFile(path.join(output, 'ShicaiMac.zip'), 'mac'),
      writeFile(path.join(output, 'mobile', 'Shicai.ipa'), 'ios'),
      writeFile(path.join(root, 'notary.json'), JSON.stringify({ status: 'Accepted', id: 'notary-id' })),
      writeFile(path.join(baselineRoot, 'approval-manifest.json'), approvalContent),
      writeFile(approvalPath, approvalContent),
    ])
    createEvidenceArchive(evidenceArchive, evidenceRoot, baselineRoot)
    const configuration = {
      outputDirectory: output,
      notaryResultPath: path.join(root, 'notary.json'),
      testEvidenceRoot: evidenceRoot,
      testEvidenceArchive: evidenceArchive,
      pixelBaselineRoot: baselineRoot,
      pixelApprovalManifest: approvalPath,
      buildNumber: '7',
      commit: 'c'.repeat(40),
    }
    const manifest = await writeManifest({
      ...configuration,
    })
    if (manifest.artifacts.length !== 2
      || manifest.evidence.testResults.resultBundles.length !== 31
      || manifest.evidence.pixelBaselines.approvedBaselineCount !== (requiredLayouts.length * requiredVariants.length * requiredScreens.length)
      || manifest.evidence.pixelBaselines.layouts.length !== requiredLayouts.length) {
      throw new Error('Apple 发布清单证据自检失败')
    }

    const missingResult = path.join(evidenceRoot, `macos-${requiredVariants[0]}.xcresult`)
    await rm(missingResult, { recursive: true })
    await expectFailure(() => writeManifest(configuration), '缺少唯一组合')
    await createResultBundle(missingResult)

    // 过去遗漏的独立页面，即使其他 299 张完整也必须阻断发布。
    for (const screen of ['06-imports', '07-backgrounds', '10-feedback']) {
      const omitted = approvalManifest.approvals.find((entry) => entry.key.endsWith(`__${screen}`))
      const file = path.join(baselineRoot, omitted.file)
      const content = await readFile(file)
      await rm(file)
      await expectFailure(() => validatePixelApprovalManifest({
        ...approvalManifest,
        approvals: approvalManifest.approvals.filter((entry) => entry !== omitted),
      }, baselineRoot), '矩阵缺少')
      await writeFile(file, content)
    }

    const firstBaseline = path.join(baselineRoot, approvalManifest.approvals[0].file)
    const originalBaseline = await readFile(firstBaseline)
    await writeFile(firstBaseline, 'tampered')
    await expectFailure(() => writeManifest(configuration), '哈希与批准记录不一致')
    await writeFile(firstBaseline, originalBaseline)

    await writeFile(approvalPath, JSON.stringify({ schemaVersion: 1, approvals: [] }))
    await expectFailure(() => writeManifest(configuration), '缺少有效像素批准清单')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

async function createResultFixtures(evidenceRoot) {
  await createResultBundle(path.join(evidenceRoot, 'watch-feedback-standard.xcresult'))
  for (const variant of requiredVariants) {
    await createResultBundle(path.join(evidenceRoot, `macos-${variant}.xcresult`))
    for (const layout of requiredLayouts.filter((value) => value.startsWith('iphone-'))) {
      await createResultBundle(path.join(evidenceRoot, `iphone-iphone-16-pro-ios-18.5-${layout}-${variant}.xcresult`))
    }
    for (const layout of requiredLayouts.filter((value) => value.startsWith('ipad-'))) {
      await createResultBundle(path.join(evidenceRoot, `ipad-ipad-pro-13-inch-m4-ios-18.5-${layout}-${variant}.xcresult`))
    }
  }
}

async function createResultBundle(bundle) {
  await mkdir(bundle, { recursive: true })
  await writeFile(path.join(bundle, 'Info.plist'), 'fixture')
}

async function createPixelFixtures(baselineRoot) {
  const devicesByLayout = {
    'iphone-portrait': 'iphone-16-pro-ios-18.5',
    'iphone-landscape': 'iphone-16-pro-ios-18.5',
    'ipad-regular-landscape': 'ipad-pro-13-inch-m4-ios-18.5',
    'ipad-compact-landscape': 'ipad-pro-13-inch-m4-ios-18.5',
    'window-1280x820': 'macos-15.5',
  }
  const approvals = []
  for (const layout of requiredLayouts) {
    for (const variant of requiredVariants) {
      for (const screen of requiredScreens) {
        const key = `${devicesByLayout[layout]}__${layout}__${variant}__${screen}`
        const file = `${key}.png`
        await writeFile(path.join(baselineRoot, file), key)
        approvals.push({
          key,
          file,
          sha256: await fileHash(path.join(baselineRoot, file)),
          approvedAt: '2026-07-22T09:41:00.000Z',
          reviewer: 'release-self-test',
          note: 'complete matrix fixture',
          sourceCommit: 'b'.repeat(40),
          sourceXcodeVersion: 'Xcode 16.4',
        })
      }
    }
  }
  return { schemaVersion: 1, updatedAt: '2026-07-22T09:41:00.000Z', approvals }
}

function createEvidenceArchive(archive, evidenceRoot, baselineRoot) {
  execFileSync('tar', [
    '-czf', archive,
    '-C', path.dirname(evidenceRoot), path.basename(evidenceRoot),
    '-C', path.dirname(baselineRoot), path.basename(baselineRoot),
  ])
}

async function expectFailure(operation, expectedMessage) {
  try {
    await operation()
  } catch (error) {
    if (`${error?.message ?? error}`.includes(expectedMessage)) return
    throw error
  }
  throw new Error(`Apple 发布清单自检没有拒绝：${expectedMessage}`)
}

function runEnvironment(name) {
  return `${process.env[name] ?? ''}`.trim() || null
}
