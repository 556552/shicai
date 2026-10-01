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

  it('passes the measured width as a unitless scale instead of an invalid length', () => {
    expect(source).toContain("'--segment-thumb-scale': `${thumb.width}`")
    expect(primitiveStyles).toContain('scaleX(var(--segment-thumb-scale, 0))')
    expect(primitiveStyles).not.toContain('scaleX(var(--segment-thumb-width')
  })
})

describe('material composer disclosure', () => {
  it('hides the bulk editor when the details element is collapsed', () => {
    expect(dialogStyles).toContain('.material-library-dialog-body > .material-add-disclosure:not([open]) > .bulk-area')
    expect(dialogStyles).toContain('display: none')
  })
})
