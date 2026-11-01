import { defineConfig, devices } from '@playwright/test'
import net from 'node:net'

const DEFAULT_E2E_PORT = 4197
const preferredPort = readPort(process.env.E2E_PORT, DEFAULT_E2E_PORT)
const port = process.env.E2E_PORT ? preferredPort : await findAvailablePort(preferredPort)
process.env.E2E_PORT = String(port)
const serverTimeout = Number(process.env.E2E_SERVER_TIMEOUT ?? 45_000)
const workers = Math.max(1, Math.floor(Number(process.env.E2E_WORKERS ?? 1)) || 1)
const useViteDevServer = process.env.E2E_DEV_SERVER === '1'
const extendedDevices = process.env.E2E_EXTENDED_DEVICES === '1'
const extendedBrowsers = process.env.E2E_EXTENDED_BROWSERS === '1'

function readPort(value: string | undefined, fallback: number) {
  const port = Number(value ?? fallback)
  if (Number.isInteger(port) && port > 0 && port <= 65535) return port
  console.warn(`E2E_PORT=${value} 无效，已使用默认端口 ${fallback}`)
  return fallback
}

async function findAvailablePort(start: number) {
  for (let offset = 0; offset < 50; offset += 1) {
    const candidate = start + offset
    if (await canListen(candidate)) return candidate
  }
  return start
}

function canListen(port: number) {
  return new Promise<boolean>((resolve) => {
    const server = net.createServer()
    server.unref()
    server.once('error', () => resolve(false))
    server.listen({ host: '127.0.0.1', port }, () => {
      server.close(() => resolve(true))
    })
  })
}

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  workers,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    screenshot: 'only-on-failure',
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'chromium-mobile', use: { ...devices['Pixel 7'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'webkit-mobile', use: { ...devices['iPhone 13'] } },
    ...(extendedBrowsers ? [{ name: 'firefox', use: { ...devices['Desktop Firefox'] } }] : []),
    ...(extendedDevices ? [
      { name: 'webkit-mobile-small', use: { ...devices['iPhone SE (3rd gen)'] } },
      { name: 'webkit-mobile-landscape', use: { ...devices['iPhone SE (3rd gen) landscape'] } },
      { name: 'webkit-tablet', use: { ...devices['iPad Pro 11'] } },
      { name: 'webkit-tablet-landscape', use: { ...devices['iPad Pro 11 landscape'] } },
    ] : []),
  ],
  // 中文注释：项目名不进入文件名，既保留既有基线，也保证页面基线可跨 CI 路径复用。
  snapshotPathTemplate: '{testDir}/{testFilePath}-snapshots/{arg}-{platform}{ext}',
  webServer: {
    command: useViteDevServer
      ? `npx vite --host 127.0.0.1 --port ${port} --strictPort`
      : `node scripts/run-e2e-server.mjs ${port}`,
    url: useViteDevServer ? `http://127.0.0.1:${port}` : `http://127.0.0.1:${port}/api/health`,
    // 禁止把测试请求发送给已有用户服务；先温和停服，让隔离目录得到回收。
    reuseExistingServer: false,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    timeout: serverTimeout,
  },
})