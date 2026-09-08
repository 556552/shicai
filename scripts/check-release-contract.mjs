import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'

const read = (file) => readFile(new URL(`../${file}`, import.meta.url), 'utf8')
const [
  workflow,
  dockerfile,
  compose,
  deploy,
  playwright,
  qualityTest,
  tauriConfig,
  cargoSource,
  cargoLock,
  desktopBootstrap,
  desktopFeedback,
  desktopMenu,
  experienceChecklist,
  appShell,
  indexSource,
  brandTitle,
  packageSource,
  opsValidate,
  preflight,
] = await Promise.all([
  read('.github/workflows/immutable-release.yml'),
  read('Dockerfile'),
  read('docker-compose.yml'),
  read('scripts/cloud-deploy.sh'),
  read('playwright.config.ts'),
  read('tests/e2e/quality-closure.spec.ts'),
  read('src-tauri/tauri.conf.json'),
  read('src-tauri/Cargo.toml'),
  read('src-tauri/Cargo.lock'),
  read('src-tauri/src/bootstrap.rs'),
  read('src-tauri/src/desktop_feedback.rs'),
  read('src-tauri/src/desktop_menu.rs'),
  read('docs/apple-release-experience-checklist.md'),
  read('src/ui/AppShell.tsx'),
  read('index.html'),
  read('src/modules/BrandTitle.tsx'),
  read('package.json'),
  read('scripts/validate-ops.sh'),
  read('scripts/cloud-deploy-preflight.sh'),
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
assert.match(workflow, /npm run test:quality/)
assert.match(workflow, /npm run test:devices/)
assert.match(workflow, /--project=chromium --project=webkit/)
assert.match(dockerfile, /org\.opencontainers\.image\.revision/)
assert.match(dockerfile, /ENV APP_RELEASE_SHA=\$\{APP_RELEASE_SHA\}/)
assert.match(compose, /APP_RELEASE_SHA/)
assert.match(deploy, /:sha-\$\{GIT_SHA\}/)
assert.match(packageSource, /"deploy:preflight"/)
assert.match(packageSource, /"check:mysql-sql"/)
assert.match(packageSource, /check:perf-guardrails && npm run check:mysql-sql &&/)
assert.doesNotMatch(deploy, /DEPLOY_PREFLIGHT(?:_COMMAND|_SKIP_REASON)?=/)
assert.doesNotMatch(preflight, /DEPLOY_PREFLIGHT_COMMAND/)
assert.match(preflight, /npm run build/)
assert.match(deploy, /cloud-deploy-preflight\.sh/)
assert.match(opsValidate, /check:mysql-sql/)
assert.match(deploy, /DEPLOY_BUILD_MODE="\$\{DEPLOY_BUILD_MODE:-local\}"/)
assert.match(deploy, /LOCAL_IMAGE_PLATFORM="\$\{LOCAL_IMAGE_PLATFORM:-linux\/amd64\}"/)
assert.match(deploy, /REMOTE_DOCKER_BUILD="\$\{REMOTE_DOCKER_BUILD:-0\}"/)
assert.match(deploy, /BACKUP_BEFORE_DEPLOY="\$\{BACKUP_BEFORE_DEPLOY:-0\}"/)
assert.match(deploy, /AUTO_ROLLBACK="\$\{AUTO_ROLLBACK:-1\}"/)
assert.match(deploy, /ADMIN_UPGRADE_NOT_BEFORE/)
assert.match(deploy, /docker save "\$\{APP_IMAGE\}"/)
assert.match(deploy, /docker load/)
assert.match(playwright, /name: 'webkit'/)
assert.match(qualityTest, /AxeBuilder/)
assert.match(tauriConfig, /"externalBin"/)
assert.match(tauriConfig, /node-runtime/)
assert.match(tauriConfig, /"titleBarStyle": "Overlay"/)
assert.match(tauriConfig, /"trafficLightPosition"/)
assert.match(cargoSource, /tauri-plugin-window-state/)
assert.match(cargoSource, /objc2-app-kit/)
assert.match(cargoLock, /name = "tauri-plugin-window-state"/)
assert.match(desktopBootstrap, /tauri_plugin_window_state::Builder/)
assert.match(desktopBootstrap, /desktop_feedback::install/)
assert.match(desktopFeedback, /NSHapticFeedbackManager/)
assert.match(desktopFeedback, /shicai:\/\/haptic/)
assert.match(desktopMenu, /SubmenuBuilder/)
assert.match(desktopMenu, /app-command-palette/)
assert.match(experienceChecklist, /VoiceOver/)
assert.match(experienceChecklist, /120fps/)
assert.match(experienceChecklist, /未附真实设备证据/)
assert.match(appShell, /data-tauri-drag-region/)
assert.match(indexSource, /brand-mark\.svg/)
assert.match(brandTitle, /brand-title-mark/)
assert.match(packageSource, /"check:version"/)
assert.match(packageSource, /"check:brand"/)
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
