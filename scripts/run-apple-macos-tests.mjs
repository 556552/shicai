import { runXcodeTest, variants } from './apple-native-test-support.mjs'

const deviceKey = process.env.APPLE_TEST_MAC_BASELINE_KEY ?? 'macos'

for (const [index, variant] of variants.entries()) {
  runXcodeTest({
    scheme: 'ShicaiMac',
    destination: 'platform=macOS',
    label: `macOS-${variant}`,
    deviceKey,
    layout: 'window-1280x820',
    variant,
    onlyTesting: index === 0 ? undefined : 'ShicaiMacUITests/ShicaiAppleUITests/testCoreWorkspaceScreensProduceNativeEvidence',
  })
}
