import { spawn } from 'node:child_process'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { loadEnv } from 'vite'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const modeIndex = args.findIndex((arg) => arg === '--mode' || arg === '-m')
const mode = (modeIndex < 0 ? undefined : args[modeIndex + 1])
  || args.find((arg) => arg.startsWith('--mode='))?.slice('--mode='.length) || 'development'
// 与 Vite 共用开发地址及显式免密开关；其余业务环境变量继续由调用方传入。
const environment = { ...loadEnv(mode, projectRoot, ['RTS_DEV_API_TARGET', 'MOBILE_PORT', 'MOBILE_HOST', 'ALLOW_OPEN_ACCESS']), ...process.env }
const children = new Set()
let stopping = false

function stop(code) {
  if (stopping) return
  stopping = true
  process.exitCode = code
  for (const child of children) child.kill('SIGTERM')
  // 子进程优先正常关闭，超时才回收，避免中断后端仍占着端口。
  setTimeout(() => {
    for (const child of children) child.kill('SIGKILL')
  }, 4500).unref()
}

function start(label, script, scriptArgs = []) {
  const child = spawn(process.execPath, [path.join(projectRoot, script), ...scriptArgs], {
    cwd: projectRoot,
    env: environment,
    // 保留终端，首次启动仍可展示后端自动生成的配对码。
    stdio: 'inherit',
  })
  children.add(child)
  child.once('error', (error) => {
    console.error(`[dev] ${label} 启动失败：${error.message}`)
    stop(1)
  })
  child.once('exit', (code) => {
    children.delete(child)
    if (!stopping) stop(code ?? 1)
  })
  return child
}

async function apiReady(target) {
  try {
    const response = await fetch(new URL('/api/access_status', target), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(1000),
    })
    const result = response.ok ? await response.json() : null
    return typeof result?.required === 'boolean' && typeof result?.authenticated === 'boolean'
  } catch {
    return false
  }
}

process.once('SIGINT', () => stop(130))
process.once('SIGTERM', () => stop(143))
process.once('exit', () => {
  for (const child of children) child.kill('SIGTERM')
})

try {
  // 显式指定 API 地址时保留独立后端工作流，不启动或关闭调用方的服务。
  if (!environment.RTS_DEV_API_TARGET && !args.some((arg) => ['--help', '-h', '--version', '-v'].includes(arg))) {
    const port = Number(environment.MOBILE_PORT || 4174)
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('MOBILE_PORT 必须是 1–65535 的整数')
    const host = environment.MOBILE_HOST?.trim() || '127.0.0.1'
    // 通配监听地址不能作为请求目标；显式配置的主机则同时用于探测与代理。
    const connectHost = host === '0.0.0.0' ? '127.0.0.1' : host === '::' ? '::1' : host
    const target = `http://${connectHost.includes(':') ? `[${connectHost}]` : connectHost}:${port}`
    environment.RTS_DEV_API_TARGET = target
    if (await apiReady(target)) {
      console.log(`[dev] 复用已启动的 API 服务：${target}`)
    } else if (!stopping) {
      environment.MOBILE_PORT = String(port)
      environment.MOBILE_HOST = host
      start('API', 'server/lan-server.mjs', ['--api-only'])
      const deadline = Date.now() + 30_000
      while (!stopping && !await apiReady(target)) {
        if (Date.now() >= deadline) throw new Error(`API 服务启动超时：${target}`)
        await delay(150)
      }
    }
  }
  if (!stopping) start('Vite', 'node_modules/vite/bin/vite.js', args)
} catch (error) {
  console.error(`[dev] ${error.message}`)
  stop(1)
}