import { RefreshCw, Download, Link2, Unplug } from 'lucide-react'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { backendResourceUrl } from '../backend'
import { useClipboardCollectorBackend } from './backendHooks'
import type { ClipboardCollectorDevice, ClipboardCollectorPairing } from './clipboardCollectorTypes'
import { NativeButton, NativeTextField } from '../ui/native'
import { downloadClipboardBlob } from './sourceArtifactDownload'
import '../styles/apple-clipboard-helper.css'

/** 可选助手独立加载；配对不会改网页识别开关，网页始终保留原有读取和粘贴入口。 */
export function ClipboardCollectorPanel() {
  const backend = useClipboardCollectorBackend()
  const [devices, setDevices] = useState<ClipboardCollectorDevice[]>([])
  const [label, setLabel] = useState('我的 Mac')
  const [pairing, setPairing] = useState<ClipboardCollectorPairing | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState<string | null>(null)
  const active = useRef(true)
  const operation = useRef(false)
  async function load() {
    const result = await backend.list()
    if (!Array.isArray(result.devices)) throw new Error('设备列表响应不完整，请重试')
    if (active.current) setDevices(result.devices)
  }
  async function run(action: () => Promise<void>) {
    if (operation.current) return
    operation.current = true; setBusy(true); setError('')
    try { await action() } catch (failure) { if (active.current) setError(failure instanceof Error ? failure.message : '助手操作未完成，请重试') }
    finally { operation.current = false; if (active.current) setBusy(false) }
  }
  const start = useEffectEvent(() => { void run(load) })
  useEffect(() => { active.current = true; start(); return () => { active.current = false } }, [])
  const configuredServer = new URL(backendResourceUrl('/') || '/', window.location.href).href.replace(/\/$/, '')
  const packageValue = pairing ? JSON.stringify({ protocolVersion: 1, serverURL: configuredServer, pairingId: pairing.pairing.id, pairingCode: pairing.pairingCode, expiresAt: pairing.pairing.expiresAt }, null, 2) : ''
  return <section className="clipboard-collector-panel" aria-label="Mac 采集助手管理">
    <p className="clipboard-help">可选安装 Mac 采集助手，持续收录 Word、微信等软件的复制内容。未安装时，网页读取、主动粘贴和前台自动检查照常使用。</p>
    <p className="clipboard-help">助手开启采集后会将符合类型与来源筛选的内容上传到当前工作区待保存历史；请在本机排除敏感应用或暂停采集。</p>
    <label className="clipboard-helper-field"><span>助手设备名称</span><NativeTextField value={label} maxLength={160} aria-label="助手设备名称" disabled={busy} onChange={(event) => setLabel(event.target.value)} /></label>
    <div className="clipboard-button-row"><NativeButton className="native-action-button" disabled={busy || !label.trim()} onClick={() => void run(async () => {
      const result = await backend.createPairing(label.trim())
      if (!result.pairing?.id || !result.pairingCode || !Number.isFinite(Date.parse(result.pairing.expiresAt))) throw new Error('配对响应不完整，请重新生成')
      if (active.current) setPairing(result)
    })}><Link2 size={15} /><span>生成助手配对码</span></NativeButton><NativeButton className="native-action-button" disabled={busy} onClick={() => void run(load)}><RefreshCw size={15} /><span>刷新设备</span></NativeButton></div>
    {pairing ? <div className="clipboard-pairing-package"><p>在 Mac 助手设置中导入此配对文件，或填写以下地址、配对编号与配对码。</p>
      <dl><dt>服务器</dt><dd>{configuredServer}</dd><dt>配对编号</dt><dd>{pairing.pairing.id}</dd><dt>配对码</dt><dd>{pairing.pairingCode}</dd></dl>
      <p className="clipboard-help">有效期至 {new Date(pairing.pairing.expiresAt).toLocaleString()}。配对码仅用于连接此设备，请妥善保管，连接完成后删除下载文件。</p>
      <NativeButton className="native-action-button" onClick={() => downloadClipboardBlob(new Blob([packageValue], { type: 'application/json' }), 'clipboard-helper-pairing.json')}><Download size={15} /><span>下载配对文件</span></NativeButton>
    </div> : null}
    <div className="clipboard-helper-devices" aria-label="已配对设备">{devices.length ? devices.map((device) => <div className="clipboard-helper-device" key={device.id}><div><strong>{device.label}</strong><small>{device.platform} · {device.agentVersion} · {device.status === 'revoked' ? '已撤销' : '已配对'}<br />最近通信：{new Date(device.lastSeenAt).toLocaleString()}</small></div>
      {device.status !== 'revoked' ? <NativeButton className="native-action-button" disabled={busy} onClick={() => setConfirm(device.id)}><Unplug size={15} /><span>撤销 {device.label}</span></NativeButton> : null}
      {confirm === device.id ? <div className="clipboard-helper-confirm"><p>撤销后停止此设备继续上传；已收录内容保留。本机离线队列仍由助手管理。</p><div className="clipboard-button-row"><NativeButton className="native-action-button" disabled={busy} onClick={() => void run(async () => { await backend.revoke(device.id); if (active.current) setConfirm(null); await load() })}>确认撤销设备</NativeButton><NativeButton className="native-action-button quiet" disabled={busy} onClick={() => setConfirm(null)}>取消</NativeButton></div></div> : null}
    </div>) : <p className="clipboard-help">{busy ? '正在读取设备…' : '尚未配对助手。'}</p>}</div>
    {error ? <p className="clipboard-warning" role="alert">{error}</p> : null}
  </section>
}