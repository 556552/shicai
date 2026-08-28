import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react'
import { AccessGateCompliance } from './ui/AccessGateCompliance'
import { NativeBoundaryButton, NativeBoundaryInput } from './ui/NativeBoundaryControls'
import './styles/apple-access-gate.css'

const AuthenticatedApp = lazy(() => import('./AuthenticatedApp'))
const ACCESS_REJECTED_EVENT = 'random-token-studio:access-rejected'
const runtimeEnvironment = import.meta.env as unknown as Record<string, unknown>
const configuredApiBase = runtimeEnvironment.VITE_API_BASE
const API_BASE = typeof configuredApiBase === 'string' ? configuredApiBase.replace(/\/$/, '') : ''
const configuredAccessTimeoutMs = Number(runtimeEnvironment.VITE_ACCESS_REQUEST_TIMEOUT_MS)
const ACCESS_REQUEST_TIMEOUT_MS = Number.isFinite(configuredAccessTimeoutMs)
  ? Math.max(3000, Math.min(60000, configuredAccessTimeoutMs))
  : 12000

type GateState = 'checking' | 'locked' | 'unlocked'

async function accessRequest<T>(command: 'access_status' | 'verify_access', payload: Record<string, unknown>, externalSignal?: AbortSignal) {
  const controller = new AbortController()
  let timedOut = false
  const timeoutId = window.setTimeout(() => {
    timedOut = true
    controller.abort()
  }, ACCESS_REQUEST_TIMEOUT_MS)
  const abortFromExternal = () => controller.abort(externalSignal?.reason)
  if (externalSignal?.aborted) abortFromExternal()
  else externalSignal?.addEventListener('abort', abortFromExternal, { once: true })
  try {
    const token = command === 'access_status'
      ? (await import('./backend')).savedAccessToken()
      : ''
    const response = await fetch(`${API_BASE}/api/${command}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { 'x-access-token': token } : {}),
      },
      credentials: 'include',
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
    const body: unknown = await response.json().catch(() => null)
    const errorValue = body && typeof body === 'object' && 'error' in body
      ? (body as { error?: unknown }).error
      : undefined
    if (!response.ok) throw new Error(typeof errorValue === 'string' ? errorValue : '访问验证失败')
    return body as T
  } catch (error) {
    if (timedOut) throw new Error('访问验证超时，请检查网络后重试', { cause: error })
    throw error
  } finally {
    window.clearTimeout(timeoutId)
    externalSignal?.removeEventListener('abort', abortFromExternal)
  }
}

function GateCard({ busy, error, onSubmit }: {
  busy: boolean
  error: string
  onSubmit?: (password: string) => Promise<void>
}) {
  const [password, setPassword] = useState('')
  const shouldAutoFocus = typeof window === 'undefined'
    || typeof window.matchMedia !== 'function'
    || !window.matchMedia('(pointer: coarse)').matches
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!onSubmit || !password.trim()) return
    // 验证失败时保留已输入内容，避免错密后还要重打一长串配对码。
    void onSubmit(password).then(() => setPassword('')).catch(() => undefined)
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
        <small>访问验证</small>
        <h1>蓍蔡</h1>
        <p>{busy
          ? (onSubmit ? '正在验证…' : '正在确认访问权限…')
          : '请输入配对码或访问密码'}</p>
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
              autoFocus={shouldAutoFocus}
            />
            <NativeBoundaryButton className="access-gate-submit" type="submit" disabled={busy || !password.trim()}>进入</NativeBoundaryButton>
            <em>配对码只在电脑端显示一次。忘记时请在电脑端重新生成后再试。</em>
          </>
        ) : null}
        {error ? <div className="access-gate-notice" role="alert">{error}</div> : null}
      </form>
      <AccessGateCompliance className="access-gate-compliance" />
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
    const controller = new AbortController()
    accessRequest<{ required: boolean; authenticated: boolean }>('access_status', {}, controller.signal)
      .then((status) => {
        if (cancelled) return
        if (status.required && !status.authenticated) void import('./backend').then(({ clearAccessToken }) => clearAccessToken())
        setState(!status.required || status.authenticated ? 'unlocked' : 'locked')
      })
      .catch(() => {
        if (cancelled) return
        // 中文注释：冷启动无法在线验证时必须保持锁定，不能把离线快照本身当成访问凭据。
        setState('locked')
        setError('暂时无法连接服务；请恢复网络并完成访问验证')
      })
      .finally(() => {
        if (!cancelled) setBusy(false)
      })
    return () => {
      cancelled = true
      controller.abort()
    }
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
      const { saveAccessToken } = await import('./backend')
      saveAccessToken(result.token)
      setState('unlocked')
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : '访问验证失败')
      throw requestError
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
