import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const pngAssets = new Map([
  ['public/pwa-192.png', 192],
  ['public/pwa-256.png', 256],
  ['public/pwa-512.png', 512],
  ['src-tauri/icons/32x32.png', 32],
  ['src-tauri/icons/128x128.png', 128],
  ['src-tauri/icons/128x128@2x.png', 256],
  ['src-tauri/icons/Square30x30Logo.png', 30],
  ['src-tauri/icons/Square44x44Logo.png', 44],
  ['src-tauri/icons/StoreLogo.png', 50],
  ['src-tauri/icons/Square71x71Logo.png', 71],
  ['src-tauri/icons/Square89x89Logo.png', 89],
  ['src-tauri/icons/Square107x107Logo.png', 107],
  ['src-tauri/icons/Square142x142Logo.png', 142],
  ['src-tauri/icons/Square150x150Logo.png', 150],
  ['src-tauri/icons/Square284x284Logo.png', 284],
  ['src-tauri/icons/Square310x310Logo.png', 310],
  ['src-tauri/icons/icon.png', 512],
])

for (const [file, expectedSize] of pngAssets) {
  const content = await readFile(file)
  assert.equal(content.subarray(1, 4).toString(), 'PNG', `${file} 不是 PNG`)
  assert.equal(content.readUInt32BE(16), expectedSize, `${file} 宽度不正确`)
  assert.equal(content.readUInt32BE(20), expectedSize, `${file} 高度不正确`)
}

const [mark, manifest, tauriConfig, icns, ico] = await Promise.all([
  readFile('public/brand-mark.svg', 'utf8'),
  readFile('public/manifest.webmanifest', 'utf8'),
  readFile('src-tauri/tauri.conf.json', 'utf8'),
  readFile('src-tauri/icons/icon.icns'),
  readFile('src-tauri/icons/icon.ico'),
])
assert.match(mark, /viewBox="0 0 512 512"/)
assert.match(mark, /<title\b/)
assert.match(mark, /<desc\b/)
for (const size of [192, 256, 512]) assert.match(manifest, new RegExp(`pwa-${size}\\.png`))
assert.match(tauriConfig, /"icons\/icon\.icns"/)
assert.match(tauriConfig, /"icons\/icon\.ico"/)
assert.ok(icns.byteLength > 100_000, 'macOS icns 资产异常')
assert.ok(ico.byteLength > 20_000, 'Windows ico 资产异常')

console.log('Brand asset contract passed.')
