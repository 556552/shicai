import { describe, expect, it } from 'vitest'
import { RESULT_DENSITY_OPTIONS, resultDensityLabel } from './resultTypes'

describe('result density labels', () => {
  it('uses one shared label source including presentation mode', () => {
    expect(resultDensityLabel('presentation')).toBe('演示')
    expect(RESULT_DENSITY_OPTIONS.map((option) => option.label)).toEqual(['舒适', '标准', '紧凑', '演示'])
  })
})
