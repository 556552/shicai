import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

const cases = [
  ['minimal health matches runtime and artifact', { ok: true }, 'fixture-release', 'fixture-release', 200, true],
  ['minimal health rejects another runtime', { ok: true }, 'other-release', 'fixture-release', 200, false],
  ['minimal health rejects another artifact', { ok: true }, 'fixture-release', 'other-release', 200, false],
  ['minimal health rejects a missing artifact', { ok: true }, 'fixture-release', null, 200, false],
  ['legacy health remains compatible', { ok: true, release: { sha: 'fixture-release' } }, '', null, 200, true],
  ['legacy health rejects another release', { ok: true, release: { sha: 'other-release' } }, 'fixture-release', 'fixture-release', 200, false],
  ['unhealthy service fails', { ok: false }, 'fixture-release', 'fixture-release', 200, false],
  ['HTTP failure fails', { ok: true }, 'fixture-release', 'fixture-release', 503, false],
]

// 执行脚本中的真实 Node 探针，防止部署与回滚再次依赖已收紧的匿名字段。
for (const file of ['cloud-deploy.sh', 'cloud-rollback.sh']) {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8')
  const probes = [...source.matchAll(/exec -T app node -e '([^']+)'/g)].map((match) => match[1])
  assert.equal(probes.length, file === 'cloud-deploy.sh' ? 2 : 1)
  for (const [name, health, runtime, artifact, status, expected] of cases) test(`${file}: ${name}`, async (t) => {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'shicai-release-health-'))
    t.after(() => rmSync(directory, { recursive: true, force: true }))
    mkdirSync(path.join(directory, 'dist'))
    if (artifact) writeFileSync(path.join(directory, 'dist/build-info.json'), JSON.stringify({ revision: artifact }))
    const server = createServer((_request, response) => {
      response.writeHead(status, { 'content-type': 'application/json' })
      response.end(JSON.stringify(health))
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => server.close())
    for (const probe of probes) {
      const code = probe.replaceAll('\\"', '"').replaceAll('${GIT_SHA}', 'fixture-release')
        .replaceAll('${HEALTH_REQUEST_TIMEOUT_MS}', '2000')
        .replaceAll('http://127.0.0.1:4174', `http://127.0.0.1:${server.address().port}`)
      const child = spawn(process.execPath, ['-e', code, 'fixture-release'], {
        cwd: directory, env: { ...process.env, APP_RELEASE_SHA: runtime }, stdio: 'ignore', timeout: 5000,
      })
      const [exitCode] = await once(child, 'exit')
      assert.equal(exitCode, expected ? 0 : 1)
    }
  })
}