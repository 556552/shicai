import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

const dockerfile = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8')
// 执行实际安装层，确保清理发生在提交该层之前，而不只检查清理语句存在。
const installLayers = dockerfile.replace(/\\\r?\n/g, ' ').split('\n')
  .filter((line) => line.startsWith('RUN ') && /\bnpm ci\b/.test(line) && line.includes('--omit=dev'))
assert.equal(installLayers.length, 1, 'expected one production dependency installation layer')
const installCommand = installLayers[0].slice(4)
const targets = ['linux/x64', 'linux/arm64', 'darwin/x64', 'win32/x64']

function fixture(t, target, { installFails = false, missingBinding = false } = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'shicai-runtime-image-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const bin = path.join(root, 'bin'); const temporary = path.join(root, 'tmp')
  mkdirSync(bin); mkdirSync(temporary)
  writeFileSync(path.join(bin, 'node'), '#!/bin/sh\n[ "$1" = "-p" ] || exit 98\nprintf "%s\\n" "$FIXTURE_RUNTIME_TARGET"', { mode: 0o755 })
  // npm 仅模拟安装结果；平台删除、缓存删除和失败传播均执行 Dockerfile 原始命令。
  writeFileSync(path.join(bin, 'npm'), `#!/bin/sh
set -eu
[ "$1" = "ci" ] || exit 98
cache="$PWD/npm-default-cache"
while [ "$#" -gt 0 ]; do
  if [ "$1" = "--cache" ]; then shift; cache="$1"; fi
  shift
done
mkdir -p "$cache"
printf 'download' > "$cache/package.tgz"
printf '%s' "$cache" > "$PWD/cache-path"
[ "$FIXTURE_INSTALL_FAILS" = "0" ] || exit 17
for target in ${targets.join(' ')}; do
  directory="node_modules/onnxruntime-node/bin/napi-v3/$target"
  mkdir -p "$directory"
  printf 'binding' > "$directory/onnxruntime_binding.node"
  printf 'runtime' > "$directory/libonnxruntime.so.1.21.0"
  ln -s libonnxruntime.so.1.21.0 "$directory/libonnxruntime.so.1"
done
if [ "$FIXTURE_MISSING_BINDING" = "1" ]; then
  rm "node_modules/onnxruntime-node/bin/napi-v3/$FIXTURE_RUNTIME_TARGET/onnxruntime_binding.node"
fi`, { mode: 0o755 })
  const result = spawnSync('/bin/sh', ['-c', installCommand], {
    cwd: root, encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, TMPDIR: temporary, NPM_REGISTRY: '',
      FIXTURE_RUNTIME_TARGET: target, FIXTURE_INSTALL_FAILS: installFails ? '1' : '0',
      FIXTURE_MISSING_BINDING: missingBinding ? '1' : '0' },
  })
  assert.ifError(result.error)
  return { root, result, binaries: path.join(root, 'node_modules/onnxruntime-node/bin/napi-v3') }
}

for (const target of ['linux/x64', 'linux/arm64']) {
  test(`runtime installation retains ${target} binaries and removes other platforms and cache in the same layer`, { skip: process.platform === 'win32' }, (t) => {
    const { root, result, binaries } = fixture(t, target)
    assert.equal(result.status, 0, result.stderr)
    assert.equal(readFileSync(path.join(binaries, target, 'onnxruntime_binding.node'), 'utf8'), 'binding')
    assert.equal(readFileSync(path.join(binaries, target, 'libonnxruntime.so.1.21.0'), 'utf8'), 'runtime')
    assert.equal(readlinkSync(path.join(binaries, target, 'libonnxruntime.so.1')), 'libonnxruntime.so.1.21.0')
    for (const other of targets.filter((value) => value !== target)) {
      assert.equal(existsSync(path.join(binaries, other)), false, `${other} binaries remain in the installation layer`)
    }
    const cache = readFileSync(path.join(root, 'cache-path'), 'utf8')
    assert.equal(existsSync(cache), false, 'npm download cache remains in the installation layer')
  })
}

test('runtime installation preserves the failure status of npm ci', { skip: process.platform === 'win32' }, (t) => {
  const { result } = fixture(t, 'linux/x64', { installFails: true })
  assert.equal(result.status, 17, result.stderr)
})

test('runtime installation rejects a missing target native binding', { skip: process.platform === 'win32' }, (t) => {
  const { result } = fixture(t, 'linux/arm64', { missingBinding: true })
  assert.notEqual(result.status, 0, 'installation succeeded without the target ONNX binding')
})