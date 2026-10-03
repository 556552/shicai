import { describe, expect, it } from 'vitest'
import source from './NativeSegmentedControl.tsx?raw'

const nodeFsSpecifier = 'node:fs'
const { readFileSync } = await import(/* @vite-ignore */ nodeFsSpecifier) as unknown as {
  readFileSync: (path: URL, encoding: 'utf8') => string
}
const dialogStyles = readFileSync(new URL('../styles/apple-dialogs.css', import.meta.url), 'utf8')
const primitiveStyles = readFileSync(new URL('../styles/apple-primitives.css', import.meta.url), 'utf8')

describe('NativeSegmentedControl thumb measurement', () => {
  it('does not put a per-render enabledIndexes array into layout-effect deps', () => {
    expect(source).not.toContain('[enabledIndexes, options, value]')
    expect(source).toContain('setThumb((current) =>')
  })

  it('draws measured width without stretching corners or shadows', () => {
    expect(source).toContain("'--segment-thumb-width': `${thumb.width}px`")
    expect(primitiveStyles).toContain('width: var(--segment-thumb-width, 0px)')
    expect(primitiveStyles).toContain('transform: translateX(var(--segment-thumb-x, 0px));')
    expect(primitiveStyles).not.toContain('scaleX(var(--segment-thumb')
  })

  it('updates when root or button geometry changes without observing per-render arrays', () => {
    expect(source).toContain('new ResizeObserver(measure)')
    expect(source).toContain('observer?.observe(root)')
    expect(source).toContain('observer?.observe(button)')
    expect(source).toContain('observer?.disconnect()')
    expect(source).toContain('[thumbIndex, optionCount, optionKey]')
  })
})

describe('material composer disclosure', () => {
  it('hides the bulk editor when the details element is collapsed', () => {
    expect(dialogStyles).toContain('.material-library-dialog-body > .material-add-disclosure:not([open]) > .bulk-area')
    expect(dialogStyles).toContain('display: none')
  })
})
