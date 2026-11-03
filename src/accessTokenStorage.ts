export const ACCESS_TOKEN_STORAGE_KEY = 'random-token-studio-access-token'

declare global {
  interface Window {
    __RTS_ACCESS_TOKEN__?: string
  }
}

/** 登录壳只读会话凭据，不加载业务调用、离线快照或队列；身份切换仍由 backend 统一处理。 */
export function readAccessToken() {
  if (window.__RTS_ACCESS_TOKEN__) return window.__RTS_ACCESS_TOKEN__
  try {
    return window.sessionStorage.getItem(ACCESS_TOKEN_STORAGE_KEY) ?? ''
  } catch {
    return ''
  }
}