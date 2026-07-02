import { Check, Copy } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

export type CodeBlockProps = {
  source: string
  language?: string
  highlightCode: boolean
  showLineNumbers: boolean
  showCodeHeader: boolean
  maxHighlightChars: number
}

type HighlightState =
  | { status: 'plain'; html: string }
  | { status: 'highlighted'; html: string }

const CODE_COPY_FEEDBACK_MS = 1400
const SHIKI_THEME = 'github-light'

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
  const [highlight, setHighlight] = useState<HighlightState>({ status: 'plain', html: '' })
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    let cancelled = false
    setHighlight({ status: 'plain', html: '' })
    if (!shouldHighlight) return

    void highlightCodeSource(normalizedSource, displayLanguage || 'text')
      .then((html) => {
        if (!cancelled) setHighlight({ status: 'highlighted', html })
      })
      .catch(() => {
        if (!cancelled) setHighlight({ status: 'plain', html: '' })
      })

    return () => {
      cancelled = true
    }
  }, [displayLanguage, normalizedSource, shouldHighlight])

  useEffect(() => {
    if (!copied) return
    const timeout = window.setTimeout(() => setCopied(false), CODE_COPY_FEEDBACK_MS)
    return () => window.clearTimeout(timeout)
  }, [copied])

  const copyCode = async () => {
    await writeClipboardText(normalizedSource)
    setCopied(true)
  }

  return (
    <figure
      className={[
        'display-code-block',
        showLineNumbers ? 'with-lines' : 'without-lines',
        highlight.status === 'highlighted' ? 'highlighted' : 'plain',
      ].join(' ')}
    >
      {showCodeHeader ? (
        <figcaption className="display-code-header">
          <span className="display-code-language">{displayLanguage || 'text'}</span>
          <button
            className="display-code-copy"
            type="button"
            aria-label={copied ? '已复制代码' : '复制代码'}
            title={copied ? '已复制代码' : '复制代码'}
            onClick={copyCode}
          >
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          </button>
        </figcaption>
      ) : null}
      <div className="display-code-body">
        {showLineNumbers ? (
          <ol className="display-code-lines" aria-hidden="true">
            {lineNumbers.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ol>
        ) : null}
        {highlight.status === 'highlighted' ? (
          <div className="display-code-html" dangerouslySetInnerHTML={{ __html: highlight.html }} />
        ) : (
          <pre className="display-code-plain"><code>{normalizedSource}</code></pre>
        )}
      </div>
    </figure>
  )
}

function normalizeCodeSource(value: string) {
  return value.replace(/\r\n|\r/g, '\n')
}

function normalizeCodeLanguage(value: string) {
  return value.trim().replace(/[^a-zA-Z0-9_+.#-]/g, '').toLowerCase()
}

function codeLineNumbers(source: string) {
  const lineCount = Math.max(1, source.split('\n').length)
  return Array.from({ length: lineCount }, (_, index) => index + 1)
}

async function highlightCodeSource(source: string, language: string) {
  const [{ codeToHtml }, { default: DOMPurify }] = await Promise.all([
    import('shiki'),
    import('dompurify'),
  ])
  const html = await codeToHtml(source, {
    lang: language,
    theme: SHIKI_THEME,
  })
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['script'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover'],
  })
}

async function writeClipboardText(text: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return
    } catch {
      // Fall back to the textarea path when clipboard permission is unavailable.
    }
  }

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
