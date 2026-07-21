import { describe, expect, it } from 'vitest'
import { isInspectorKeyboardShortcut } from './useAppEnvironment'

describe('inspector keyboard shortcut', () => {
  it('uses Command/Control + Option + I without colliding with document import', () => {
    expect(isInspectorKeyboardShortcut({ altKey: true, ctrlKey: false, key: 'i', metaKey: true, shiftKey: false })).toBe(true)
    expect(isInspectorKeyboardShortcut({ altKey: false, ctrlKey: false, key: 'i', metaKey: true, shiftKey: true })).toBe(false)
  })
})
