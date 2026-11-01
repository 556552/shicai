import { lookup } from 'node:dns/promises'
import { Agent } from 'node:https'
import net from 'node:net'
import { httpError } from '../utils/errors.mjs'
import { WEB_PUSH_TIMEOUT_MS } from './config.mjs'
import { isPrivateNetworkAddress } from './web-document.mjs'

const allowedPorts = new Set((process.env.WEB_PUSH_ALLOWED_PORTS ?? '443').split(',')
  .map((value) => Number(value.trim())).filter((port) => Number.isInteger(port) && port > 0 && port <= 65535))
const hostName = (value) => `${value}`.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')

export async function resolveWebPushEndpoint(value, { lookupHost = lookup, timeoutMs = WEB_PUSH_TIMEOUT_MS } = {}) {
  let url
  try { url = new URL(`${value ?? ''}`.trim()) }
  catch { throw httpError('Web Push 订阅地址格式不正确') }
  if (url.protocol !== 'https:' || url.username || url.password || url.href.length > 4096) {
    throw httpError('Web Push 只支持不含账号密码的 HTTPS 订阅地址')
  }
  if (!allowedPorts.has(Number(url.port || 443))) throw httpError('Web Push 订阅端口不在允许列表中')
  const hostname = hostName(url.hostname)
  if (hostname === 'localhost' || hostname === 'localhost.localdomain' || hostname.endsWith('.localhost')) {
    throw httpError('Web Push 订阅不能访问本机或内网')
  }
  const version = net.isIP(hostname)
  let timer
  let results
  try {
    // DNS 校验也有总时限；超时的解析即使稍后完成，也不会进入投递阶段。
    results = version ? [{ address: hostname, family: version }] : await Promise.race([
      lookupHost(hostname, { all: true, verbatim: true }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(httpError('Web Push 订阅地址解析超时', 504)), timeoutMs) }),
    ])
  } finally { clearTimeout(timer) }
  const addresses = results.map((entry) => {
    const family = net.isIP(entry.address)
    // 统一 IPv6 的点分尾部写法，再复用网页导入已有的私网/保留地址判定。
    const address = family === 6 ? hostName(new URL(`https://[${entry.address}]/`).hostname) : entry.address
    if (!family || family !== entry.family || isPrivateNetworkAddress(address)) {
      throw httpError('Web Push 订阅不能访问本机或内网')
    }
    return { address, family }
  })
  if (!addresses.length) throw httpError('Web Push 订阅地址没有可用的公网地址')
  return { url, hostname, addresses }
}

export function createPinnedWebPushAgent({ hostname, addresses }) {
  // 每次投递独享 agent，不复用上一次 DNS/连接；TLS 仍按原始主机名校验证书。
  return new Agent({ keepAlive: false, lookup: (requestedHost, options, callback) => {
    if (hostName(requestedHost) !== hostname) {
      callback(httpError('Web Push 投递主机与校验结果不一致'))
      return
    }
    const family = Number(typeof options === 'number' ? options : options?.family) || 0
    const selected = addresses.filter((entry) => !family || entry.family === family)
    if (!selected.length) {
      callback(Object.assign(new Error('Web Push 订阅地址不支持指定的 IP 协议'), { code: 'EAI_ADDRFAMILY' }))
      return
    }
    if (options?.all) callback(null, selected.map((entry) => ({ ...entry })))
    else callback(null, selected[0].address, selected[0].family)
  } })
}