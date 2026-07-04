const CODE_THEME_QUERY = '(prefers-color-scheme: dark)'

// 中文注释：是什么：normalizeCodeSource 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeCodeSource 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function normalizeCodeSource(value: string) {
  return value.replace(/\r\n|\r/g, '\n')
}

// 中文注释：是什么：normalizeCodeLanguage 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeCodeLanguage 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function normalizeCodeLanguage(value: string) {
  return value.trim().replace(/[^a-zA-Z0-9_+.#-]/g, '').toLowerCase()
}

// 中文注释：是什么：codeLineNumbers 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 codeLineNumbers 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function codeLineNumbers(source: string) {
  const lineCount = Math.max(1, source.split('\n').length)
  // 中文注释：是什么：from 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 from 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return Array.from({ length: lineCount }, (_, index) => index + 1)
}

// 中文注释：是什么：codeThemeForColorScheme 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 codeThemeForColorScheme 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function codeThemeForColorScheme(prefersDark: boolean) {
  return prefersDark ? 'github-dark' : 'github-light'
}

// 中文注释：是什么：subscribePreferredColorScheme 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 subscribePreferredColorScheme 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function subscribePreferredColorScheme(onStoreChange: () => void) {
  // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined
  const query = window.matchMedia(CODE_THEME_QUERY)
  query.addEventListener('change', onStoreChange)
  // 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return () => query.removeEventListener('change', onStoreChange)
}

// 中文注释：是什么：preferredDarkColorSchemeSnapshot 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 preferredDarkColorSchemeSnapshot 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function preferredDarkColorSchemeSnapshot() {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia(CODE_THEME_QUERY).matches
}

// 中文注释：是什么：writeCodeBlockClipboardText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 writeCodeBlockClipboardText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
    document.execCommand('copy')
  } finally {
    document.body.removeChild(textarea)
  }
}
