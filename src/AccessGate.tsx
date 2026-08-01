import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react'
import { NativeButton, NativeTextField } from './ui/native'
import './styles/apple-access-gate.css'

const AuthenticatedApp = lazy(() => import('./AuthenticatedApp'))
const runtimeEnvironment = import.meta.env as unknown as Record<string, unknown>
const configuredApiBase = runtimeEnvironment.VITE_API_BASE
const API_BASE = typeof configuredApiBase === 'string' ? configuredApiBase.replace(/\/$/, '') : ''

type GateState = 'checking' | 'locked' | 'unlocked' | 'fallback'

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
            <NativeTextField
              className="access-gate-input"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              aria-label="配对码或访问密码"
              autoComplete="current-password"
              placeholder="配对码或访问密码"
              autoFocus
            />
            <NativeButton className="access-gate-submit" type="submit" disabled={busy || !password.trim()}>进入</NativeButton>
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
      .catch(() => {
        // 网络不可用时加载主体，由既有离线快照恢复流程决定是否可以进入。
        if (!cancelled) setState('fallback')
      })
      .finally(() => {
        if (!cancelled) setBusy(false)
      })
    return () => { cancelled = true }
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

  if (state === 'unlocked' || state === 'fallback') {
    return (
      <Suspense fallback={<GateCard busy error="" />}>
        <AuthenticatedApp initialAccessUnlocked={state === 'unlocked'} />
      </Suspense>
    )
  }
  return <GateCard busy={busy} error={error} onSubmit={state === 'locked' ? verify : undefined} />
}
