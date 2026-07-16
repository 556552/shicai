import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const projectRoot = new URL('../', import.meta.url)
const [packageSource, tauriSource, cargoSource] = await Promise.all([
  readFile(new URL('package.json', projectRoot), 'utf8'),
  readFile(new URL('src-tauri/tauri.conf.json', projectRoot), 'utf8'),
  readFile(new URL('src-tauri/Cargo.toml', projectRoot), 'utf8'),
])
const packageVersion = JSON.parse(packageSource).version
const tauriVersion = JSON.parse(tauriSource).version
const cargoVersion = cargoSource.match(/^version\s*=\s*"([^"]+)"/m)?.[1]

assert.match(packageVersion, /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/, 'package.json 版本号无效')
assert.equal(tauriVersion, packageVersion, 'Tauri 版本必须与 package.json 一致')
assert.equal(cargoVersion, packageVersion, 'Cargo 版本必须与 package.json 一致')

if (process.env.GITHUB_REF_TYPE === 'tag') {
  assert.equal(process.env.GITHUB_REF_NAME, `v${packageVersion}`, '发布标签必须与应用版本一致')
}

console.log(`版本契约通过：${packageVersion}`)
