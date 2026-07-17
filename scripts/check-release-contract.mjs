import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'

const read = (file) => readFile(new URL(`../${file}`, import.meta.url), 'utf8')
const [workflow, dockerfile, compose, deploy, playwright, qualityTest, tauriConfig, packageSource] = await Promise.all([
  read('.github/workflows/immutable-release.yml'),
  read('Dockerfile'),
  read('docker-compose.yml'),
  read('scripts/cloud-deploy.sh'),
  read('playwright.config.ts'),
  read('tests/e2e/quality-closure.spec.ts'),
  read('src-tauri/tauri.conf.json'),
  read('package.json'),
])

for (const secret of ['APPLE_CERTIFICATE', 'APPLE_CERTIFICATE_PASSWORD', 'APPLE_SIGNING_IDENTITY', 'APPLE_ID', 'APPLE_PASSWORD', 'APPLE_TEAM_ID']) {
  assert.match(workflow, new RegExp(secret), `签名发布缺少 ${secret}`)
}
assert.match(workflow, /github\.sha|GITHUB_SHA/)
assert.match(workflow, /codesign --verify/)
assert.match(workflow, /stapler validate/)
assert.match(workflow, /create-release-manifest/)
assert.match(workflow, /attest-build-provenance@[a-f0-9]{40}/)
assert.match(workflow, /npm sbom --sbom-format cyclonedx/)
assert.match(workflow, /cargo metadata --locked/)
assert.match(dockerfile, /org\.opencontainers\.image\.revision/)
assert.match(dockerfile, /ENV APP_RELEASE_SHA=\$\{APP_RELEASE_SHA\}/)
assert.match(compose, /APP_RELEASE_SHA/)
assert.match(deploy, /:sha-\$\{GIT_SHA\}/)
assert.match(deploy, /DEPLOY_BUILD_MODE="\$\{DEPLOY_BUILD_MODE:-local\}"/)
assert.match(deploy, /LOCAL_IMAGE_PLATFORM="\$\{LOCAL_IMAGE_PLATFORM:-linux\/amd64\}"/)
assert.match(deploy, /REMOTE_DOCKER_BUILD="\$\{REMOTE_DOCKER_BUILD:-0\}"/)
assert.match(deploy, /docker save "\$\{APP_IMAGE\}"/)
assert.match(deploy, /docker load/)
assert.match(playwright, /name: 'webkit'/)
assert.match(qualityTest, /AxeBuilder/)
assert.match(tauriConfig, /"externalBin"/)
assert.match(tauriConfig, /node-runtime/)
assert.match(packageSource, /"check:version"/)
assert.match(packageSource, /"check:desktop"/)
assert.match(packageSource, /"check:calendar-release"/)

const workflowDirectory = new URL('../.github/workflows/', import.meta.url)
for (const file of await readdir(workflowDirectory)) {
  if (!file.endsWith('.yml') && !file.endsWith('.yaml')) continue
  const source = await readFile(new URL(file, workflowDirectory), 'utf8')
  for (const match of source.matchAll(/uses:\s+[^\s#]+@([^\s#]+)/g)) {
    assert.match(match[1], /^[a-f0-9]{40}$/, `${file} 的 action 必须固定完整 commit SHA`)
  }
}
console.log('阶段 4 发布、WebKit 与无障碍质量契约通过')
