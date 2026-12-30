import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DraftNumberField } from './DraftNumberField'

describe('DraftNumberField', () => {
  it('renders numeric bounds and auto-sized percentage width from value', () => {
    const html = renderToStaticMarkup(
      <DraftNumberField
        aria-label="完成程度"
        autoChWidth
        fieldClassName="feedback-percentage-field"
        min={0}
        max={100}
        step={5}
        trailing="%"
        value={75}
        onValueChange={() => undefined}
      />,
    )
    expect(html).toContain('type="number"')
    expect(html).toContain('min="0"')
    expect(html).toContain('max="100"')
    expect(html).toContain('width:calc(2ch + 8px)')
    expect(html).toContain('value="75"')
    expect(html).toContain('>%<')
  })

  it('preserves explicit min/max/integer props when value is zero', () => {
    const html = renderToStaticMarkup(
      <DraftNumberField
        aria-label="优先级"
        integer
        min={0}
        max={10000}
        fallbackValue={100}
        value={0}
        onValueChange={() => undefined}
      />,
    )
    expect(html).toContain('inputMode="numeric"')
    expect(html).toContain('value="0"')
  })
})