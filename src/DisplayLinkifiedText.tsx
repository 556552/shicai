import { Fragment, memo, useMemo, type ReactNode } from 'react'
import { displayReaderHighlightWithinBudget } from './displayRuntime'
import { displayLinkifyEnabled, splitDisplayLinkSegments } from './displayLinkify'
import { displayHoldCopy } from './displayHoldCopy'
import './styles/apple-autolink.css'

type DisplayLinkifiedTextProps = {
  text: string
  enabled?: boolean
  highlightKeywords?: string[]
}

type DisplayPlainBodyProps = DisplayLinkifiedTextProps & {
  className?: string
}

// Markdown 和纯文本字段共用长按交互与复制提示样式。
export function DisplayCopyField({ children }: { children: ReactNode }) {
  return <span className="display-copy-field" {...displayHoldCopy}>{children}</span>
}

export const DisplayLinkifiedText = memo(function DisplayLinkifiedText({
  text,
  enabled = true,
  highlightKeywords,
}: DisplayLinkifiedTextProps) {
  const segments = useMemo(
    () => displayLinkifyEnabled(enabled) ? splitDisplayLinkSegments(text) : [{ type: 'text' as const, text }],
    [enabled, text],
  )
  return (
    <>
      {segments.map((segment, index) => {
        const highlighted = highlightDisplayText(segment.text, highlightKeywords)
        if (segment.type === 'text') return <Fragment key={`${index}:${segment.text.slice(0, 24)}`}>{highlighted}</Fragment>
        if (segment.type === 'field') return <DisplayCopyField key={index}>{highlighted}</DisplayCopyField>
        return (
          <a
            {...displayHoldCopy}
            className="display-autolink"
            href={segment.href}
            key={`${index}:${segment.href}`}
            onClick={(event) => event.stopPropagation()}
            rel="noreferrer"
            target="_blank"
          >
            {highlighted}
          </a>
        )
      })}
    </>
  )
})

export function DisplayPlainBody({ className, ...props }: DisplayPlainBodyProps) {
  return (
    <pre className={className || undefined}>
      <DisplayLinkifiedText {...props} />
    </pre>
  )
}

function highlightDisplayText(text: string, keywords?: string[]) {
  const list = keywords?.filter(Boolean).slice(0, 8) ?? []
  if (!list.length) return text
  const pattern = new RegExp(`(${list.map(escapeRegExp).join('|')})`, 'gi')
  if (!displayReaderHighlightWithinBudget(text, pattern)) return text
  return text.split(pattern).map((part, index) =>
    list.some((keyword) => part.toLowerCase() === keyword.toLowerCase())
      ? <mark key={`${part}-${index}`}>{part}</mark>
      : part,
  )
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
