import { resolvedColorSchemeSnapshot, subscribeResolvedColorScheme } from './colorScheme'

export function normalizeCodeSource(value: string) {
  return value
}

export function normalizeCodeLanguage(value: string) {
  return value.trim().replace(/[^a-zA-Z0-9_+.#-]/g, '').toLowerCase()
}

export function codeLineNumbers(source: string) {
  const lineCount = Math.max(1, source.split('\n').length)
  return Array.from({ length: lineCount }, (_, index) => index + 1)
}

export function codeThemeForColorScheme(prefersDark: boolean) {
  return prefersDark ? 'github-dark' : 'github-light'
}

// 高亮主题跟随「生效配色」而不是系统偏好：手动把应用切成浅色时，代码块必须一起变浅。
export function subscribePreferredColorScheme(onStoreChange: () => void) {
  return subscribeResolvedColorScheme(onStoreChange)
}

export function preferredDarkColorSchemeSnapshot() {
  return resolvedColorSchemeSnapshot() === 'dark'
}

export async function writeCodeBlockClipboardText(text: string) {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return
    } catch {
      // Fall back to the textarea path when clipboard permission is unavailable.
    }
  }
  if (typeof document === 'undefined') throw new Error('Clipboard fallback is unavailable')

  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', 'true')
  textarea.style.position = 'fixed'
  textarea.style.left = '-9999px'
  textarea.style.top = '0'
  document.body.appendChild(textarea)
  textarea.focus()
  textarea.select()

  try {
    if (!document.execCommand('copy')) throw new Error('Clipboard copy was rejected')
  } finally {
    document.body.removeChild(textarea)
  }
}
