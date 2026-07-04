import { Check, Copy } from 'lucide-react'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import {
  codeLineNumbers,
  codeThemeForColorScheme,
  normalizeCodeLanguage,
  normalizeCodeSource,
  preferredDarkColorSchemeSnapshot,
  subscribePreferredColorScheme,
  writeCodeBlockClipboardText,
} from './codeBlockUtils'
import { NativeButton } from './ui/NativeButton'

export type CodeBlockProps = {
  source: string
  language?: string
  highlightCode: boolean
  showLineNumbers: boolean
  showCodeHeader: boolean
  maxHighlightChars: number
}

type HighlightState =
  | { key: string; status: 'highlighted'; html: string }

const CODE_COPY_FEEDBACK_MS = 1400

// 中文注释：是什么：CodeBlock 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function CodeBlock({
  source,
  language = '',
  highlightCode,
  showLineNumbers,
  showCodeHeader,
  maxHighlightChars,
}: CodeBlockProps) {
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const normalizedSource = useMemo(() => normalizeCodeSource(source), [source])
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const displayLanguage = useMemo(() => normalizeCodeLanguage(language), [language])
  // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  const lineNumbers = useMemo(() => codeLineNumbers(normalizedSource), [normalizedSource])
  const shouldHighlight = highlightCode && normalizedSource.length <= maxHighlightChars
  const shikiTheme = codeThemeForColorScheme(usePreferredDarkColorScheme())
  const highlightKey = useMemo(
    // 中文注释：是什么：useMemo 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useMemo 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    () => [shikiTheme, displayLanguage || 'text', normalizedSource].join('\u0000'),
    [displayLanguage, normalizedSource, shikiTheme],
  )
  const [highlight, setHighlight] = useState<HighlightState | null>(null)
  const activeHighlight = shouldHighlight && highlight?.key === highlightKey ? highlight : null
  const [copied, setCopied] = useState(false)

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    if (!shouldHighlight) return
    let cancelled = false

    void highlightCodeSource(normalizedSource, displayLanguage || 'text', shikiTheme)
      // 中文注释：是什么：then 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 then 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .then((html) => {
        if (!cancelled) setHighlight({ key: highlightKey, status: 'highlighted', html })
      })
      // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .catch(() => undefined)

    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => {
      cancelled = true
    }
  }, [displayLanguage, highlightKey, normalizedSource, shouldHighlight, shikiTheme])

  // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  useEffect(() => {
    if (!copied) return
    // 中文注释：是什么：setTimeout 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 setTimeout 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const timeout = window.setTimeout(() => setCopied(false), CODE_COPY_FEEDBACK_MS)
    // 中文注释：是什么：useEffect 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useEffect 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
    return () => window.clearTimeout(timeout)
  }, [copied])

  // 中文注释：是什么：copyCode 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 copyCode 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  const copyCode = async () => {
    await writeCodeBlockClipboardText(normalizedSource)
    setCopied(true)
  }

  return (
    <figure
      className={[
        'display-code-block',
        showLineNumbers ? 'with-lines' : 'without-lines',
        shikiTheme === 'github-dark' ? 'theme-dark' : 'theme-light',
        activeHighlight ? 'highlighted' : 'plain',
      ].join(' ')}
    >
      {showCodeHeader ? (
        <figcaption className="display-code-header">
          <span className="display-code-language">{displayLanguage || 'text'}</span>
          <NativeButton
            className="display-code-copy"
            type="button"
            aria-label={copied ? '已复制代码' : '复制代码'}
            title={copied ? '已复制代码' : '复制代码'}
            onClick={copyCode}
          >
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          </NativeButton>
        </figcaption>
      ) : null}
      <div className="display-code-body">
        {showLineNumbers ? (
          <ol className="display-code-lines" aria-hidden="true">
            {lineNumbers.map(
              /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
              (line) => (
              <li key={line}>{line}</li>
            ))}
          </ol>
        ) : null}
        {activeHighlight ? (
          <div className="display-code-html" dangerouslySetInnerHTML={{ __html: activeHighlight.html }} />
        ) : (
          <pre className="display-code-plain"><code>{normalizedSource}</code></pre>
        )}
      </div>
    </figure>
  )
}

// 中文注释：是什么：usePreferredDarkColorScheme 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 usePreferredDarkColorScheme 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
function usePreferredDarkColorScheme() {
  // 中文注释：是什么：useSyncExternalStore 相关的 Hook 函数或回调；为什么：Hook 影响状态、副作用、缓存或订阅，需要标明触发边界；用处：在当前位置提供 useSyncExternalStore 所需的状态派生、副作用执行或清理逻辑；目的：降低后续调整依赖、生命周期和闭包时的误判风险。
  return useSyncExternalStore(subscribePreferredColorScheme, preferredDarkColorSchemeSnapshot, () => false)
}

// 中文注释：是什么：highlightCodeSource 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 highlightCodeSource 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function highlightCodeSource(source: string, language: string, theme: ReturnType<typeof codeThemeForColorScheme>) {
  const [{ codeToHtml }, { default: DOMPurify }] = await Promise.all([
    import('shiki'),
    import('dompurify'),
  ])
  const html = await codeToHtml(source, {
    lang: language,
    theme,
  })
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['script'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover'],
  })
}
