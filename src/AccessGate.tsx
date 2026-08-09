import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react'
import { NativeBoundaryButton, NativeBoundaryInput } from './ui/NativeBoundaryControls'
import './styles/apple-access-gate.css'

const AuthenticatedApp = lazy(() => import('./AuthenticatedApp'))
const ACCESS_REJECTED_EVENT = 'random-token-studio:access-rejected'
const runtimeEnvironment = import.meta.env as unknown as Record<string, unknown>
const configuredApiBase = runtimeEnvironment.VITE_API_BASE
const API_BASE = typeof configuredApiBase === 'string' ? configuredApiBase.replace(/\/$/, '') : ''

type GateState = 'checking' | 'locked' | 'unlocked'

async function accessRequest<T>(command: 'access_status' | 'verify_access', payload: Record<string, unknown>) {
  const response = await fetch(`${API_BASE}/api/${command}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(payload),
  })
  const body: unknown = await response.json().catch(() => null)
  const errorValue = body && typeof body === 'object' && 'error' in body
    ? (body as { error?: unknown }).error
    : undefined
  if (!response.ok) throw new Error(typeof errorValue === 'string' ? errorValue : '访问验证失败')
  return body as T
}

function GateCard({ busy, error, onSubmit }: {
  busy: boolean
  error: string
  onSubmit?: (password: string) => Promise<void>
}) {
  const [password, setPassword] = useState('')
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!onSubmit || !password.trim()) return
    void onSubmit(password).then(() => setPassword(''))
  }
  return (
    <main className="access-gate-shell" aria-busy={busy}>
      <div className="access-gate-poem" aria-label="蓍蔡题诗">
        <p>六合茫茫皆一算，乾坤往往总三爻。</p>
        <p>残灯卦影侵罗幕，宿雨蓍香冷画桥。</p>
        <span aria-hidden="true" />
        <strong>穷蓍蔡以像告，考爻彖以情言。</strong>
        <p>欲问灵心谁解得，春云无字过青霄。</p>
      </div>
      <form className="access-gate-card" onSubmit={submit}>
        <small>手机访问</small>
        <h1>蓍蔡</h1>
        <p>{busy ? '正在检查访问状态' : '请输入电脑终端首次显示的配对码或已配置的访问密码'}</p>
        {onSubmit ? (
          <>
            <NativeBoundaryInput
              className="native-input access-gate-input"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              aria-label="配对码或访问密码"
              autoComplete="current-password"
              placeholder="配对码或访问密码"
              autoFocus
            />
            <NativeBoundaryButton className="access-gate-submit" type="submit" disabled={busy || !password.trim()}>进入</NativeBoundaryButton>
            <em>配对码仅显示一次；忘记时可在电脑运行 npm run mobile:reset-access 后重启服务。</em>
          </>
        ) : null}
        {error ? <div className="access-gate-notice" role="alert">{error}</div> : null}
      </form>
    </main>
  )
}

export default function AccessGate({ desktop }: { desktop: boolean }) {
  const [state, setState] = useState<GateState>(desktop ? 'unlocked' : 'checking')
  const [busy, setBusy] = useState(!desktop)
  const [error, setError] = useState('')

  useEffect(() => {
    if (desktop) return
    let cancelled = false
    accessRequest<{ required: boolean; authenticated: boolean }>('access_status', {})
      .then((status) => {
        if (!cancelled) setState(!status.required || status.authenticated ? 'unlocked' : 'locked')
      })
      .catch(async () => {
        // 中文注释：服务不可达时只允许已有离线快照的设备进入，避免把普通网络错误误判为已授权。
        const { hasOfflineAppDataSnapshot } = await import('./modules/offlineDatabase')
        const canOpenOffline = await hasOfflineAppDataSnapshot().catch(() => false)
        if (cancelled) return
        setState(canOpenOffline ? 'unlocked' : 'locked')
        if (!canOpenOffline) setError('暂时无法连接服务，且本机没有可用的离线快照')
      })
      .finally(() => {
        if (!cancelled) setBusy(false)
      })
    return () => { cancelled = true }
  }, [desktop])

  useEffect(() => {
    if (desktop) return
    const handleRejectedAccess = () => {
      setBusy(false)
      setError('登录状态已失效，请重新验证')
      setState('locked')
    }
    window.addEventListener(ACCESS_REJECTED_EVENT, handleRejectedAccess)
    return () => window.removeEventListener(ACCESS_REJECTED_EVENT, handleRejectedAccess)
  }, [desktop])

  const verify = async (password: string) => {
    setBusy(true)
    setError('')
    try {
      const result = await accessRequest<{ token: string }>('verify_access', { password })
      window.__RTS_ACCESS_TOKEN__ = result.token
      setState('unlocked')
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : '访问验证失败')
    } finally {
      setBusy(false)
    }
  }

  if (state === 'unlocked') {
    return (
      <Suspense fallback={<GateCard busy error="" />}>
        <AuthenticatedApp />
      </Suspense>
    )
  }
  return <GateCard busy={busy} error={error} onSubmit={state === 'locked' ? verify : undefined} />
}
