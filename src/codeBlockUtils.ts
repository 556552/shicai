const CODE_THEME_QUERY = '(prefers-color-scheme: dark)'

export function normalizeCodeSource(value: string) {
  return value.replace(/\r\n|\r/g, '\n')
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

export function subscribePreferredColorScheme(onStoreChange: () => void) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined
  const query = window.matchMedia(CODE_THEME_QUERY)
  query.addEventListener('change', onStoreChange)
  return () => query.removeEventListener('change', onStoreChange)
}

export function preferredDarkColorSchemeSnapshot() {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia(CODE_THEME_QUERY).matches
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
