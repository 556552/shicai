import { describe, expect, it } from 'vitest'

const nodeFsSpecifier = 'node:fs'
const { readFileSync } = await import(/* @vite-ignore */ nodeFsSpecifier) as unknown as {
  readFileSync: (path: URL, encoding: 'utf8') => string
}

const actionCounterStyles = readFileSync(
  new URL('./styles/apple-action-counter.css', import.meta.url),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '')
const shellStyles = readFileSync(
  new URL('./styles/apple-shell.css', import.meta.url),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '')

function selectorBlock(source: string, selector: string) {
  const start = source.indexOf(`${selector} {`)
  if (start < 0) return ''
  const bodyStart = source.indexOf('{', start) + 1
  const end = source.indexOf('\n}', bodyStart)
  return end < 0 ? '' : source.slice(bodyStart, end)
}

function mediaBlock(source: string, query: string) {
  const start = source.indexOf(`@media ${query}`)
  if (start < 0) return ''
  const bodyStart = source.indexOf('{', start) + 1
  let depth = 1
  let index = bodyStart
  while (index < source.length && depth > 0) {
    if (source[index] === '{') depth += 1
    else if (source[index] === '}') depth -= 1
    index += 1
  }
  return source.slice(bodyStart, index - 1)
}

describe('topbar activity rail keeps counter icons usable', () => {
  it('does not shrink the rail when the quote widget wants space', () => {
    expect(selectorBlock(actionCounterStyles, '.topbar-activity-rail')).toMatch(/flex:\s*0\s+0\s+auto/)
    expect(selectorBlock(actionCounterStyles, '.topbar-activity-rail')).not.toMatch(/flex:\s*0\s+1\s+430px/)
    expect(selectorBlock(shellStyles, '.quote-widget')).toMatch(/min-width:\s*0/)
    expect(selectorBlock(shellStyles, '.quote-widget')).not.toContain('min-width: 260px')
  })

  it('keeps the counter chip wide enough for the click, showcase and settings buttons', () => {
    const compact = mediaBlock(actionCounterStyles, '(max-width: 1160px)')
    expect(compact).toMatch(/\.action-counter-trigger-copy\s*\{[\s\S]*display:\s*none/)
    expect(compact).not.toContain('.action-counter-trigger-copy small')
    expect(compact).not.toContain('flex-basis: 94px')
    expect(actionCounterStyles).not.toContain('flex-basis: 94px')
    expect(selectorBlock(actionCounterStyles, '.action-counter-trigger')).toContain('min-width: var(--apple-control-height)')
  })
})
