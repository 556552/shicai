import type { ShotQuote } from '../../shared/shotArchetypeCatalog.mjs'
import '../styles/apple-spider-verse-quotes.css'

export function SpiderVerseQuote({ quote, sustained = false }: { quote: ShotQuote; sustained?: boolean }) {
  return (
    <span className={`spider-verse-quote${sustained ? ' is-sustained' : ''}`}>
      <strong lang="zh-CN">{quote.text}</strong>
      {quote.original ? <span className="spider-verse-quote-original" lang="en">{quote.original}</span> : null}
      {quote.speaker || quote.source ? <small>{[quote.speaker, quote.source].filter(Boolean).join(' · ')}</small> : null}
    </span>
  )
}