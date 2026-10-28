import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { backendResourceUrl } from '../backend'
import { useClipboardCollectorBackend } from './backendHooks'
import type { ClipboardCollectorDevice, ClipboardCollectorPairing, ClipboardHelperReleaseStatus } from './clipboardCollectorTypes'
import { OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, offlineQueueScope } from './offlineQueueScope'
import { loadClipboardHelperRelease, normalizedClipboardHelperServer, verifiedClipboardHelperDownload } from './clipboardHelperDownload'
import { NativeButton, NativeEmptyState, NativeTextField } from '../ui/native'
import { NativeAssetIcon } from '../ui/NativeAssetIcon'
import fileGlyph from '../assets/states/file-text.svg'
import { downloadClipboardBlob } from './sourceArtifactDownload'
import '../styles/apple-clipboard-helper.css'

export type ClipboardCollectorView = 'empty' | 'pairing' | 'devices' | 'error' | 'checking' | 'downloading' | 'unavailable'

/** 可选助手独立加载；配对不会改网页识别开关，网页始终保留原有读取和粘贴入口。 */
export function ClipboardCollectorPanel({ onViewChange }: { onViewChange?: (view: ClipboardCollectorView) => void } = {}) {
  const backend = useClipboardCollectorBackend()
  const [devices, setDevices] = useState<ClipboardCollectorDevice[]>([])
  const [label, setLabel] = useState('我的 Mac')
  const [pairing, setPairing] = useState<ClipboardCollectorPairing | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState<string | null>(null)
  const [releaseStatus, setReleaseStatus] = useState<ClipboardHelperReleaseStatus | null>(null)
  const [downloading, setDownloading] = useState(false)
  const [loadingDevices, setLoadingDevices] = useState(false)
  const [loadingRelease, setLoadingRelease] = useState(false)
  const [deviceError, setDeviceError] = useState('')
  const [downloadError, setDownloadError] = useState('')
  const view: ClipboardCollectorView = downloading ? 'downloading' : loadingRelease ? 'checking' : downloadError ? 'error' : pairing ? 'pairing' : releaseStatus && !releaseStatus.available ? 'unavailable' : devices.length ? 'devices' : 'empty'
  // 让宿主标题跟随当前面板状态，异步下载、校验和配对逻辑仍由助手独立持有。
  useEffect(() => { onViewChange?.(view) }, [onViewChange, view])
  const active = useRef(false)
  const scope = useRef('')
  const requests = useRef({ devices: null as AbortController | null, release: null as AbortController | null, download: null as AbortController | null, mutation: null as AbortController | null })
  const isActive = (controller: AbortController) => active.current && !controller.signal.aborted && scope.current === offlineQueueScope()
  async function loadDevices() {
    if (!active.current) return
    requests.current.devices?.abort()
    const controller = new AbortController()
    requests.current.devices = controller; setLoadingDevices(true); setDeviceError('')
    try {
      const result = await backend.list({ signal: controller.signal, timeoutMs: 15000, maxAttempts: 1 })
      if (!isActive(controller)) return
      if (!Array.isArray(result.devices)) throw new Error('设备列表响应不完整，请重试')
      setDevices(result.devices)
    } catch (failure) { if (isActive(controller)) setDeviceError(failure instanceof Error ? failure.message : '读取设备失败，请重试') }
    finally { if (requests.current.devices === controller) { requests.current.devices = null; if (active.current) setLoadingDevices(false) } }
  }
  async function loadRelease() {
    if (!active.current) return
    requests.current.release?.abort()
    const controller = new AbortController()
    requests.current.release = controller; setLoadingRelease(true)
    try {
      const result = await loadClipboardHelperRelease(controller.signal)
      if (isActive(controller)) setReleaseStatus(result)
    } catch (failure) { if (isActive(controller)) setReleaseStatus({ available: false, reason: failure instanceof Error ? failure.message : '暂时无法读取助手发布信息，请刷新后重试' }) }
    finally { if (requests.current.release === controller) { requests.current.release = null; if (active.current) setLoadingRelease(false) } }
  }
  async function run(action: (signal: AbortSignal) => Promise<void>) {
    if (!active.current || requests.current.mutation) return
    const controller = new AbortController()
    requests.current.mutation = controller; setBusy(true); setError('')
    try { await action(controller.signal) } catch (failure) { if (isActive(controller)) setError(failure instanceof Error ? failure.message : '助手操作未完成，请重试') }
    finally { if (requests.current.mutation === controller) { requests.current.mutation = null; if (active.current) setBusy(false) } }
  }
  const start = useEffectEvent(() => { void loadDevices(); void loadRelease() })
  useEffect(() => {
    active.current = true; scope.current = offlineQueueScope()
    let cancelled = false
    const stop = () => { active.current = false; Object.values(requests.current).forEach((controller) => controller?.abort()) }
    const onScope = () => { stop(); setPairing(null); setDevices([]); setReleaseStatus(null); setConfirm(null) }
    // StrictMode 的挂载检查先完成，再发起可取消请求，避免复挂载沿用首次已取消的操作。
    queueMicrotask(() => { if (!cancelled && active.current) start() })
    window.addEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, onScope)
    return () => { cancelled = true; stop(); window.removeEventListener(OFFLINE_QUEUE_SCOPE_CHANGED_EVENT, onScope) }
  }, [])
  let configuredServer = ''
  try { configuredServer = normalizedClipboardHelperServer(new URL(backendResourceUrl('/') || '/', window.location.href).href) ?? '' } catch { /* 配置异常显示提示，不让可选助手破坏网页。 */ }
  async function downloadHelper() {
    if (!active.current || requests.current.download || requests.current.release) return
    const controller = new AbortController()
    requests.current.download = controller; setDownloading(true); setDownloadError('')
    try {
      // 打开窗口后管理员可能已更新安装包，每次下载重新确认清单，避免沿用旧 SHA 或地址。
      const latest = await loadClipboardHelperRelease(controller.signal)
      if (!isActive(controller)) return
      setReleaseStatus(latest)
      if (!latest.available || !latest.release) throw new Error(latest.reason || '尚未发布 Mac 助手安装包')
      const blob = await verifiedClipboardHelperDownload(latest.release, configuredServer, controller.signal)
      if (isActive(controller)) downloadClipboardBlob(blob, latest.release.fileName)
    } catch (failure) { if (isActive(controller)) setDownloadError(failure instanceof Error ? failure.message : '助手下载失败，请重试') }
    finally { if (requests.current.download === controller) { requests.current.download = null; if (active.current) setDownloading(false) } }
  }
  const transient = view === 'checking' || view === 'downloading' || view === 'unavailable'
  const release = releaseStatus?.available ? releaseStatus.release : undefined
  const serverMatches = Boolean(release && normalizedClipboardHelperServer(release.serverURL) === normalizedClipboardHelperServer(configuredServer))
  const packageValue = pairing ? JSON.stringify({ protocolVersion: 1, serverURL: configuredServer, pairingId: pairing.pairing.id, pairingCode: pairing.pairingCode, expiresAt: pairing.pairing.expiresAt }, null, 2) : ''
  return <section className="clipboard-collector-panel" data-helper-view={view} aria-label="Mac 采集助手管理">
    <p className="clipboard-help">可选安装 Mac 采集助手，持续收录 Word、微信等软件的复制内容。未安装时，网页读取、主动粘贴和前台自动检查照常使用。</p>
    <p className="clipboard-helper-privacy">助手开启采集后会将符合类型与来源筛选的内容上传到当前工作区待保存历史；请在本机排除敏感应用或暂停采集。</p>
    <div className="clipboard-pairing-package">
      <div className="clipboard-pairing-package"><div className="clipboard-button-row"><NativeButton className="native-action-button" title={release ? `版本 ${release.version} · macOS ${release.minimumMacOS} 及以上 · Apple Silicon / Intel` : undefined} aria-label="下载已配置 Mac 助手" busy={downloading} disabled={loadingRelease || !serverMatches} onClick={() => void downloadHelper()}><span>下载已配置 Mac 助手</span></NativeButton>
        {downloading ? <NativeButton className="native-action-button quiet" onClick={() => { requests.current.download?.abort(); setDownloadError('已取消助手下载，可重新下载') }}>取消下载</NativeButton> : null}</div>
        <div className="clipboard-button-row"><NativeButton className="native-action-button" busy={loadingRelease} aria-label="刷新安装包" disabled={downloading} onClick={() => void loadRelease()}><span>刷新安装包</span></NativeButton></div></div>
      {release ? <p className="clipboard-help clipboard-helper-release-status">{serverMatches ? '已预填当前服务器地址。安装后仍需配对并手动开启采集。' : '安装包预填的服务器与当前工作区不一致，请联系管理员重新发布。'}</p> : <p className="clipboard-help clipboard-helper-release-status">{loadingRelease ? '正在检查助手安装包…' : releaseStatus?.reason || '暂时无法读取助手发布信息，请刷新后重试'}</p>}
      {!configuredServer ? <p className="clipboard-warning">当前服务器地址无效，请检查配置后重新打开助手管理。</p> : null}
      {downloadError ? <p className="clipboard-warning" role="alert">{downloadError}</p> : null}
      {release?.distribution === 'development' ? <p className="clipboard-warning">此包为开发测试版，尚未完成 Apple 公证。</p> : null}
    </div>
    {/* 安装包请求与配对独立；临时态收起管理区，用户仍可随时展开并操作。 */}
    <details aria-label="配对与设备管理" open={!transient}><summary hidden={!transient}>配对与设备管理</summary><div className="clipboard-pairing-package">
    <label className="clipboard-helper-field"><span>助手设备名称</span><NativeTextField value={label} maxLength={160} aria-label="助手设备名称" disabled={busy} onChange={(event) => setLabel(event.target.value)} /></label>
    <div className="clipboard-button-row"><NativeButton className="native-action-button" disabled={busy || !label.trim() || !configuredServer} onClick={() => void run(async (signal) => {
      const result = await backend.createPairing(label.trim(), { signal })
      if (!result.pairing?.id || !result.pairingCode || !Number.isFinite(Date.parse(result.pairing.expiresAt))) throw new Error('配对响应不完整，请重新生成')
      if (active.current && !signal.aborted && scope.current === offlineQueueScope()) setPairing(result)
    })}><span>生成助手配对码</span></NativeButton><NativeButton className="native-action-button" busy={loadingDevices} aria-label="刷新设备" disabled={busy} onClick={() => void loadDevices()}><span>刷新设备</span></NativeButton></div>
    {pairing ? <div className="clipboard-pairing-package"><strong className="clipboard-helper-section-title">导入配对文件</strong><p className="clipboard-help">在 Mac 助手设置中导入此配对文件，或填写以下地址、配对编号与配对码。</p>
      <dl><dt>服务器</dt><dd>{configuredServer}</dd><dt>配对编号</dt><dd>{pairing.pairing.id}</dd><dt>配对码</dt><dd>{pairing.pairingCode}</dd></dl>
      <p className="clipboard-help">有效期至 {new Date(pairing.pairing.expiresAt).toLocaleString()}。配对码仅用于连接此设备，请妥善保管，连接完成后删除下载文件。</p>
      <NativeButton className="native-action-button" onClick={() => { if (active.current && scope.current === offlineQueueScope()) downloadClipboardBlob(new Blob([packageValue], { type: 'application/json' }), 'clipboard-helper-pairing.json') }}><span>下载配对文件</span></NativeButton>
    </div> : null}
    <div className="clipboard-helper-devices" aria-label="已配对设备">{devices.length ? devices.map((device) => <div className="clipboard-helper-device clipboard-button-row" key={device.id}><div><strong>{device.label}</strong><small>{device.platform} · {device.agentVersion} · {device.status === 'revoked' ? '已撤销' : '已配对'}<br />最近通信：{new Date(device.lastSeenAt).toLocaleString()}</small></div>
      {device.status !== 'revoked' ? <NativeButton className="native-action-button" disabled={busy} onClick={() => setConfirm(device.id)}><span>撤销 {device.label}</span></NativeButton> : null}
      {confirm === device.id ? <div className="clipboard-helper-confirm"><p>撤销后停止此设备继续上传；已收录内容保留。本机离线队列仍由助手管理。</p><div className="clipboard-button-row"><NativeButton className="native-action-button" disabled={busy} onClick={() => void run(async (signal) => { await backend.revoke(device.id, { signal }); if (active.current && !signal.aborted) { setConfirm(null); await loadDevices() } })}>确认撤销设备</NativeButton><NativeButton className="native-action-button quiet" disabled={busy} onClick={() => setConfirm(null)}>取消</NativeButton></div></div> : null}
    </div>) : loadingDevices || deviceError ? <p className="clipboard-help">{loadingDevices ? '正在读取设备…' : '暂时无法读取设备，请刷新重试。'}</p> : <NativeEmptyState className="clipboard-helper-empty" icon={<NativeAssetIcon asset={fileGlyph} size={24} />} title="尚未配对助手。" />}</div>
    {deviceError ? <p className="clipboard-warning" role="alert">{deviceError}</p> : null}
    {error ? <p className="clipboard-warning" role="alert">{error}</p> : null}
    </div></details>
  </section>
}