import { defineConfig, devices } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import config from './playwright.config'

if (process.env.E2E_DEV_SERVER === '1') throw new Error('PWA 验收需要生产 dist，不能使用 Vite 开发服务器')

const workerOnly = process.env.E2E_PWA_WORKER_ONLY === '1'
const distDir = !workerOnly && process.env.E2E_DIST_DIR ? path.resolve(process.env.E2E_DIST_DIR) : ''
if (distDir) {
  // 复用正式产物前仍校验它与所属源码的身份，不复制产物或跳过发布校验。
  execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { assertCurrentFrontendBuild } from './server/runtime/build-identity.mjs'
    await assertCurrentFrontendBuild({ projectRoot: ${JSON.stringify(path.dirname(distDir))}, distDir: ${JSON.stringify(distDir)} })
  `], { stdio: 'inherit' })
}
const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`
const staticServer = distDir ? {
  command: [process.execPath, 'node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port',
    new URL(config.use!.baseURL!).port, '--strictPort', '--outDir', distDir].map(quote).join(' '),
  url: config.use!.baseURL!,
  reuseExistingServer: false,
  gracefulShutdown: { signal: 'SIGTERM' as const, timeout: 10_000 },
} : config.webServer

// 独立运行真实 worker，避免普通 E2E 的请求拦截与离线缓存互相影响。
export default defineConfig({
  ...config,
  testDir: './tests/pwa',
  // 轻量生命周期夹具直接运行当前 worker；生产壳验收仍要求有效 dist。
  testMatch: workerOnly ? '**/worker-lifecycle.spec.ts' : undefined,
  workers: 1,
  timeout: 45_000,
  use: { ...config.use, serviceWorkers: 'allow' },
  projects: [{ name: 'chromium-pwa', use: { ...devices['Desktop Chrome'] } }],
  webServer: workerOnly ? undefined : staticServer,
})