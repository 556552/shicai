import { defineConfig } from '@playwright/test'
import net from 'node:net'

const DEFAULT_E2E_PORT = 4197
const preferredPort = readPort(process.env.E2E_PORT, DEFAULT_E2E_PORT)
const port = process.env.E2E_PORT ? preferredPort : await findAvailablePort(preferredPort)
process.env.E2E_PORT = String(port)
const serverTimeout = Number(process.env.E2E_SERVER_TIMEOUT ?? 45_000)
const workers = Math.max(1, Math.floor(Number(process.env.E2E_WORKERS ?? 1)) || 1)

// 中文注释：是什么：读取并校验 E2E 服务端口，非法值回退到默认端口；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
function readPort(value: string | undefined, fallback: number) {
  const port = Number(value ?? fallback)
  if (Number.isInteger(port) && port > 0 && port <= 65535) return port
  console.warn(`E2E_PORT=${value} 无效，已使用默认端口 ${fallback}`)
  return fallback
}

// 中文注释：是什么：从首选端口开始探测可监听端口，减少本地 E2E 启动冲突；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
async function findAvailablePort(start: number) {
  for (let offset = 0; offset < 50; offset += 1) {
    const candidate = start + offset
    if (await canListen(candidate)) return candidate
  }
  return start
}

// 中文注释：是什么：用临时 TCP 服务判断指定端口是否可用；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
function canListen(port: number) {
  // 中文注释：是什么：处理端口探测 Promise 回调；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
  return new Promise<boolean>((resolve) => {
    const server = net.createServer()
    server.unref()
    // 中文注释：是什么：处理端口监听失败回调；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
    server.once('error', () => resolve(false))
    // 中文注释：是什么：处理端口监听成功回调；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
    server.listen({ host: '0.0.0.0', port }, () => {
      // 中文注释：是什么：处理端口探测服务关闭回调；为什么：该说明补充当前函数或回调的职责背景；用处：帮助维护者理解当前位置承担的处理内容；目的：减少后续阅读、排查和修改时的误解。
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
