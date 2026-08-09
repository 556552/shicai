import '../styles/apple-release-center.css'
import { AlertTriangle, CheckCircle2, Clock3, Download, RefreshCw, ShieldCheck } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { NativeButton, NativeSelectField, NativeSwitch, NativeTextField } from '../ui/native'
import { useReleaseBackend } from './backendHooks'
import type {
  PreparedReleaseUpdate,
  ReleaseCenterState,
  ReleaseChannel,
  ReleasePolicy,
  ReleasePreflight,
} from './releaseCenterTypes'

const CHECK_INTERVAL_OPTIONS = [
  { value: '60', label: '每小时' },
  { value: '360', label: '每 6 小时' },
  { value: '720', label: '每 12 小时' },
  { value: '1440', label: '每天' },
]
const DEFER_OPTIONS = [
  { value: '0', label: '不延迟' },
  { value: '1', label: '延迟 1 天' },
  { value: '3', label: '延迟 3 天' },
  { value: '7', label: '延迟 7 天' },
  { value: '14', label: '延迟 14 天' },
  { value: '30', label: '延迟 30 天' },
]

const DEFAULT_RELEASE_POLICY: ReleasePolicy = {
  automaticCheck: false,
  checkIntervalMinutes: 1440,
  channel: 'stable',
  autoBackup: true,
  autoRollback: true,
  deferDays: 0,
  backupRetentionCount: 10,
  backupIncludeMedia: true,
}

function clientPlatform() {
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) return 'desktop'
  return 'web'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function fallbackReleaseCenterState(
  client: { clientPlatform: string; clientVersion: string },
  currentVersion: string | undefined,
): ReleaseCenterState {
  return {
    policy: DEFAULT_RELEASE_POLICY,
    currentVersion: currentVersion ?? client.clientVersion,
    currentChannel: 'stable',
    clientPlatform: client.clientPlatform,
    release: null,
    update: {
      detected: false,
      available: false,
      deferred: false,
      deferredUntil: null,
      message: '更新中心暂未返回可用配置',
    },
    compatibility: {
      status: 'unknown',
      clientVersion: client.clientVersion,
      cloudVersion: '',
      message: '等待更新中心返回兼容信息',
    },
    check: {
      configured: false,
      source: 'none',
      manifestUrlConfigured: false,
      checkedAt: null,
      error: null,
    },
  }
}

function releaseCenterStateOrFallback(
  value: unknown,
  client: { clientPlatform: string; clientVersion: string },
  currentVersion: string | undefined,
) {
  const record = isRecord(value) ? value : null
  return isRecord(record?.policy) && isRecord(record?.update) && isRecord(record?.compatibility) && isRecord(record?.check)
    ? value as ReleaseCenterState
    : fallbackReleaseCenterState(client, currentVersion)
}

function statusLabel(status: ReleasePreflight['checks'][number]['status']) {
  if (status === 'pass') return '通过'
  if (status === 'warning') return '提醒'
  return '阻断'
}

export function ReleaseCenterPanel({ busy, currentVersion }: { busy: boolean; currentVersion?: string }) {
  const backend = useReleaseBackend()
  const client = useMemo(() => ({
    clientVersion: currentVersion ?? '',
    clientPlatform: clientPlatform(),
  }), [currentVersion])
  const [center, setCenter] = useState<ReleaseCenterState | null>(null)
  const [policy, setPolicy] = useState<ReleasePolicy | null>(null)
  const [preflight, setPreflight] = useState<ReleasePreflight | null>(null)
  const [prepared, setPrepared] = useState<PreparedReleaseUpdate | null>(null)
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')

  async function run<T>(task: () => Promise<T>, apply: (value: T) => void) {
    setLoading(true)
    setMessage('')
    try {
      apply(await task())
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '操作失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    void backend.load(client)
      .then((value) => {
        if (!active) return
        const next = releaseCenterStateOrFallback(value, client, currentVersion)
        setCenter(next)
        setPolicy(next.policy)
      })
      .catch((error) => {
        if (active) setMessage(error instanceof Error ? error.message : '更新中心载入失败')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [backend, client, currentVersion])

  function applyCenter(value: ReleaseCenterState) {
    const next = releaseCenterStateOrFallback(value, client, currentVersion)
    setCenter(next)
    setPolicy(next.policy)
    setPreflight(null)
    setPrepared(null)
    setMessage(next.update.message)
  }

  function patchPolicy(patch: Partial<ReleasePolicy>) {
    setPolicy((current) => current ? { ...current, ...patch } : current)
  }

  const disabled = busy || loading
  const release = center?.release

  return (
    <section className="system-settings-card release-center-card" aria-busy={loading}>
      <div className="system-settings-card-head release-center-head">
        <span className="eyebrow">发布</span>
        <strong>更新与发布中心</strong>
        <small>统一管理版本通道、自动检查、升级保护和云端兼容策略。</small>
      </div>

      <div className="release-center-summary">
        <div>
          <small>当前版本</small>
          <strong>{center?.currentVersion ?? currentVersion ?? '读取中'}</strong>
          <span>{center?.currentChannel === 'beta' ? '测试版构建' : '稳定版构建'}</span>
        </div>
        <div data-status={center?.update.available ? 'available' : 'current'}>
          <small>通道版本</small>
          <strong>{release?.version ?? '未配置'}</strong>
          <span>{center?.update.message ?? '正在读取发布清单'}</span>
        </div>
        <div data-status={center?.compatibility.status === 'compatible' ? 'compatible' : 'warning'}>
          <small>云端兼容</small>
          <strong>{center?.compatibility.status === 'compatible' ? '兼容' : '需关注'}</strong>
          <span>{center?.compatibility.message ?? '等待版本信息'}</span>
        </div>
        <div>
          <small>上次检查</small>
          <strong>{center?.check.checkedAt?.slice(0, 16).replace('T', ' ') ?? '尚未检查'}</strong>
          <span>{center?.check.source === 'manifest' ? '远端发布清单' : center?.check.source === 'environment' ? '环境变量' : '未配置更新源'}</span>
        </div>
      </div>

      {policy ? (
        <div className="release-policy-grid">
          <NativeSelectField<ReleaseChannel>
            label="更新通道"
            value={policy.channel}
            options={[
              { value: 'stable', label: '稳定版' },
              { value: 'beta', label: '测试版' },
            ]}
            onChange={(channel) => patchPolicy({ channel })}
            disabled={disabled}
          />
          <NativeSelectField<string>
            label="自动检查频率"
            value={String(policy.checkIntervalMinutes)}
            options={CHECK_INTERVAL_OPTIONS}
            onChange={(value) => patchPolicy({ checkIntervalMinutes: Number(value) })}
            disabled={disabled || !policy.automaticCheck}
          />
          <NativeSelectField<string>
            label="管理员延迟升级"
            value={String(policy.deferDays)}
            options={DEFER_OPTIONS}
            onChange={(value) => patchPolicy({ deferDays: Number(value) })}
            disabled={disabled}
          />
          <label>
            <span>备份保留份数</span>
            <NativeTextField
              type="number"
              min={1}
              max={100}
              value={policy.backupRetentionCount}
              onChange={(event) => patchPolicy({ backupRetentionCount: Number(event.target.value) })}
              disabled={disabled || !policy.autoBackup}
            />
          </label>
          <NativeSwitch
            checked={policy.automaticCheck}
            label="自动检查更新"
            onChange={(event) => patchPolicy({ automaticCheck: event.target.checked })}
            disabled={disabled}
          />
          <NativeSwitch
            checked={policy.autoBackup}
            label="更新前自动备份"
            onChange={(event) => patchPolicy({ autoBackup: event.target.checked })}
            disabled={disabled}
          />
          <NativeSwitch
            checked={policy.backupIncludeMedia}
            label="备份包含媒体文件"
            onChange={(event) => patchPolicy({ backupIncludeMedia: event.target.checked })}
            disabled={disabled || !policy.autoBackup}
          />
          <NativeSwitch
            checked={policy.autoRollback}
            label="失败自动回滚"
            onChange={(event) => patchPolicy({ autoRollback: event.target.checked })}
            disabled={disabled}
          />
        </div>
      ) : null}

      <div className="button-row release-center-actions">
        <NativeButton
          className="native-action-button"
          type="button"
          onClick={() => policy && void run(() => backend.savePolicy(policy, client), applyCenter)}
          disabled={disabled || !policy}
        >
          <ShieldCheck size={16} />
          <span>保存策略</span>
        </NativeButton>
        <NativeButton
          className="native-action-button"
          type="button"
          onClick={() => void run(() => backend.check(client), applyCenter)}
          disabled={disabled}
        >
          <RefreshCw size={16} />
          <span>立即检查</span>
        </NativeButton>
        <NativeButton
          className="native-action-button"
          type="button"
          onClick={() => void run(() => backend.preflight(client), (value) => {
            const nextCenter = releaseCenterStateOrFallback(value.center, client, currentVersion)
            setCenter(nextCenter)
            setPolicy(nextCenter.policy)
            setPreflight(value.preflight)
            setPrepared(null)
            setMessage(value.preflight.ok ? '数据迁移预检通过' : '预检发现阻断项')
          })}
          disabled={disabled || !center?.update.detected}
        >
          <CheckCircle2 size={16} />
          <span>迁移预检</span>
        </NativeButton>
        <NativeButton
          className="native-action-button primary"
          type="button"
          onClick={() => void run(() => backend.prepare(client), (value) => {
            const nextCenter = releaseCenterStateOrFallback(value.center, client, currentVersion)
            setCenter(nextCenter)
            setPolicy(nextCenter.policy)
            setPreflight(value.preflight)
            setPrepared(value)
            setMessage(value.message)
          })}
          disabled={disabled || !center?.update.available}
        >
          <Download size={16} />
          <span>准备升级</span>
        </NativeButton>
      </div>

      {message ? <div className="release-center-message" role="status">{message}</div> : null}

      {release ? (
        <div className="release-notes">
          <div>
            <strong>版本 {release.version} 更新说明</strong>
            <span>{release.publishedAt ? `发布于 ${release.publishedAt.slice(0, 10)}` : '发布时间未提供'}</span>
          </div>
          {release.notes.length ? (
            <ul>
              {release.notes.map((note, index) => <li key={`${index}-${note}`}>{note}</li>)}
            </ul>
          ) : <span>发布清单未内嵌更新说明。</span>}
          {release.notesUrl || (release.downloadUrl && center?.update.available) ? (
            <div className="release-note-links">
              {release.notesUrl ? (
                <a href={release.notesUrl} target="_blank" rel="noreferrer">查看完整更新说明</a>
              ) : null}
              {release.downloadUrl && center?.update.available ? (
                <a href={release.downloadUrl} target="_blank" rel="noreferrer">下载更新包</a>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {preflight ? (
        <div className="release-preflight" data-status={preflight.ok ? 'pass' : 'blocked'}>
          <div>
            <strong>{preflight.ok ? '升级预检通过' : '升级预检未通过'}</strong>
            <span>目标版本 {preflight.targetVersion ?? '未知'} · {preflight.checkedAt.slice(0, 16).replace('T', ' ')}</span>
          </div>
          <div className="release-preflight-list">
            {preflight.checks.map((check) => (
              <div key={check.code} data-status={check.status}>
                {check.status === 'pass'
                  ? <CheckCircle2 size={16} />
                  : check.status === 'warning'
                    ? <Clock3 size={16} />
                    : <AlertTriangle size={16} />}
                <span>
                  <strong>{check.label} · {statusLabel(check.status)}</strong>
                  <small>{check.message}</small>
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {prepared?.backup ? (
        <div className="release-prepared">
          <CheckCircle2 size={18} />
          <span>
            <strong>更新准备完成</strong>
            <small>{prepared.backup.details.fileName} · 已生成并校验，可进入现有不可变镜像发布流程。</small>
          </span>
        </div>
      ) : null}
    </section>
  )
}
