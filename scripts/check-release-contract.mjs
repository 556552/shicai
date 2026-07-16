import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const read = (file) => readFile(new URL(`../${file}`, import.meta.url), 'utf8')
const [workflow, dockerfile, compose, deploy, playwright, qualityTest] = await Promise.all([
  read('.github/workflows/immutable-release.yml'),
  read('Dockerfile'),
  read('docker-compose.yml'),
  read('scripts/cloud-deploy.sh'),
  read('playwright.config.ts'),
  read('tests/e2e/quality-closure.spec.ts'),
])

for (const secret of ['APPLE_CERTIFICATE', 'APPLE_CERTIFICATE_PASSWORD', 'APPLE_SIGNING_IDENTITY', 'APPLE_ID', 'APPLE_PASSWORD', 'APPLE_TEAM_ID']) {
  assert.match(workflow, new RegExp(secret), `签名发布缺少 ${secret}`)
}
assert.match(workflow, /github\.sha|GITHUB_SHA/)
assert.match(workflow, /codesign --verify/)
assert.match(workflow, /stapler validate/)
assert.match(workflow, /create-release-manifest/)
assert.match(dockerfile, /org\.opencontainers\.image\.revision/)
assert.match(compose, /APP_RELEASE_SHA/)
assert.match(deploy, /:sha-\$\{GIT_SHA\}/)
assert.match(playwright, /name: 'webkit'/)
assert.match(qualityTest, /AxeBuilder/)
console.log('阶段 4 发布、WebKit 与无障碍质量契约通过')
