import { defineConfig } from '@playwright/test'
import net from 'node:net'

const DEFAULT_E2E_PORT = 4197
const preferredPort = readPort(process.env.E2E_PORT, DEFAULT_E2E_PORT)
const port = process.env.E2E_PORT ? preferredPort : await findAvailablePort(preferredPort)
process.env.E2E_PORT = String(port)
const serverTimeout = Number(process.env.E2E_SERVER_TIMEOUT ?? 45_000)
const workers = Math.max(1, Math.floor(Number(process.env.E2E_WORKERS ?? 1)) || 1)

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
    server.listen({ host: '0.0.0.0', port }, () => {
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
  },
  webServer: {
    command: `MOBILE_PORT=${port} MOBILE_ACCESS_PASSWORD=e2e-test node server/lan-server.mjs`,
    url: `http://127.0.0.1:${port}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: serverTimeout,
  },
})
