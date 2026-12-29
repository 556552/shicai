import { lazy, Suspense, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { readAccessToken } from './accessTokenStorage'
import { AccessGateCompliance } from './ui/AccessGateCompliance'
import { EntryBrand } from './ui/EntryBrand'
import { NativeBoundaryButton, NativeBoundaryInput } from './ui/NativeBoundaryControls'
import './styles/apple-access-gate.css'

const AuthenticatedApp = lazy(() => import('./AuthenticatedApp'))
const ACCESS_REJECTED_EVENT = 'random-token-studio:access-rejected'
// 只内联登录壳使用的公开配置，避免整个构建环境对象进入入口。
const configuredApiBase: unknown = import.meta.env.VITE_API_BASE
const API_BASE = typeof configuredApiBase === 'string' ? configuredApiBase.replace(/\/$/, '') : ''
const configuredAccessTimeoutMs = Number(import.meta.env.VITE_ACCESS_REQUEST_TIMEOUT_MS)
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
      ? readAccessToken()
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
    // 代理也可能返回 200，只有符合当前命令协议的响应才可解锁。
    if (!body || typeof body !== 'object' || (command === 'access_status'
      ? !('required' in body && typeof body.required === 'boolean' && 'authenticated' in body && typeof body.authenticated === 'boolean')
      : !('token' in body && typeof body.token === 'string' && body.token.trim()))) {
      throw new Error('访问验证响应异常，请重试')
    }
    return body as T
  } catch (error) {
    if (timedOut) throw new Error('访问验证超时，请检查网络后重试', { cause: error })
    if (error instanceof TypeError) throw new Error('无法连接服务器，请检查网络后重试', { cause: error })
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
  const passwordId = useId()
  const submitting = useRef(false)
  const hintId = `${passwordId}-hint`
  const errorId = `${passwordId}-error`
  const shouldAutoFocus = typeof window === 'undefined'
    || typeof window.matchMedia !== 'function'
    || !window.matchMedia('(pointer: coarse)').matches
  const message = busy
    ? (onSubmit ? '正在验证…' : '正在确认访问权限…')
    : '输入配对码或访问密码，继续你的工作台。'
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (busy || submitting.current || !onSubmit || !password.trim()) return
    // 同一帧重复提交也只发一次请求；失败时保留密码，成功后再清空。
    submitting.current = true
    void onSubmit(password).then(() => setPassword('')).catch(() => undefined)
      .finally(() => { submitting.current = false })
  }
  return (
    <main className="access-gate-shell" aria-busy={busy}>
      <section className="access-gate-story" aria-label="蓍蔡">
        <EntryBrand />
        <div className="access-gate-story-body">
          <h2 className="access-gate-motto">让积累，<br />遇见新的可能。</h2>
          <div className="access-gate-poem" aria-label="蓍蔡题诗">
            <p>六合茫茫皆一算，乾坤往往总三爻。</p>
            <p>残灯卦影侵罗幕，宿雨蓍香冷画桥。</p>
            <strong><span>穷蓍蔡以像告，</span><span>考爻彖以情言。</span></strong>
            <p>欲问灵心谁解得，春云无字过青霄。</p>
          </div>
          <p className="access-gate-story-caption">收藏素材 · 随机生成 · 持续学习</p>
        </div>
      </section>
      <section className="access-gate-access" aria-label="访问验证">
        <form className="access-gate-card" onSubmit={submit}>
          <small className="access-gate-eyebrow">访问验证</small>
          <div className="access-gate-heading">
            <h1>欢迎回来</h1>
            <p>{message}</p>
          </div>
          {onSubmit ? (
            <>
              <div className="access-gate-field">
                <label htmlFor={passwordId}>配对码或访问密码</label>
                <NativeBoundaryInput
                  id={passwordId}
                  className="native-input access-gate-input"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  aria-describedby={[hintId, error ? errorId : ''].filter(Boolean).join(' ')}
                  aria-invalid={Boolean(error)}
                  autoComplete="current-password"
                  placeholder="请输入配对码或访问密码"
                  autoFocus={shouldAutoFocus}
                  disabled={busy}
                />
                {error ? <div id={errorId} className="access-gate-notice" role="alert">{error}</div> : null}
              </div>
              <NativeBoundaryButton className="access-gate-submit" type="submit" disabled={busy || !password.trim()}>
                {busy ? '正在验证…' : '进入工作台'}
              </NativeBoundaryButton>
              <aside id={hintId} className="access-gate-help">
                <strong>关于配对码</strong>
                <p>配对码只在首次启动时显示一次。<br />忘记时，请在主设备重新生成后再试。</p>
              </aside>
            </>
          ) : <div className="access-gate-checking" role="status" aria-live="polite">{message}</div>}
          {!onSubmit && error ? <div className="access-gate-notice" role="alert">{error}</div> : null}
        </form>
        <div className="access-gate-footer">
          <p>蓍蔡 · 个人素材与学习工作台</p>
          <AccessGateCompliance className="access-gate-compliance" />
        </div>
      </section>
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
