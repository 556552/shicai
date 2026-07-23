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

export function CodeBlock({
  source,
  language = '',
  highlightCode,
  showLineNumbers,
  showCodeHeader,
  maxHighlightChars,
}: CodeBlockProps) {
  const normalizedSource = useMemo(() => normalizeCodeSource(source), [source])
  const displayLanguage = useMemo(() => normalizeCodeLanguage(language), [language])
  const lineNumbers = useMemo(() => codeLineNumbers(normalizedSource), [normalizedSource])
  const shouldHighlight = highlightCode && normalizedSource.length <= maxHighlightChars
  const shikiTheme = codeThemeForColorScheme(usePreferredDarkColorScheme())
  const highlightKey = useMemo(
    () => [shikiTheme, displayLanguage || 'text', normalizedSource].join('\u0000'),
    [displayLanguage, normalizedSource, shikiTheme],
  )
  const [highlight, setHighlight] = useState<HighlightState | null>(null)
  const activeHighlight = shouldHighlight && highlight?.key === highlightKey ? highlight : null
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!shouldHighlight) return
    let cancelled = false

    void highlightCodeSource(normalizedSource, displayLanguage || 'text', shikiTheme)
      .then((html) => {
        if (!cancelled) setHighlight({ key: highlightKey, status: 'highlighted', html })
      })
      .catch(() => undefined)

    return () => {
      cancelled = true
    }
  }, [displayLanguage, highlightKey, normalizedSource, shouldHighlight, shikiTheme])

  useEffect(() => {
    if (!copied) return
    const timeout = window.setTimeout(() => setCopied(false), CODE_COPY_FEEDBACK_MS)
    return () => window.clearTimeout(timeout)
  }, [copied])

  const copyCode = async () => {
    try {
      await writeCodeBlockClipboardText(normalizedSource)
      setCopied(true)
    } catch {
      setCopied(false)
    }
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

function usePreferredDarkColorScheme() {
  return useSyncExternalStore(subscribePreferredColorScheme, preferredDarkColorSchemeSnapshot, () => false)
}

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
