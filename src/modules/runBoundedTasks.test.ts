import { describe, expect, it } from 'vitest'
import { runBoundedTasks } from './runBoundedTasks'

describe('runBoundedTasks', () => {
  it('keeps result order while bounding active work', async () => {
    let active = 0
    let maximumActive = 0
    const results = await runBoundedTasks([3, 1, 2, 0], 2, async (value) => {
      active += 1
      maximumActive = Math.max(maximumActive, active)
      await new Promise((resolve) => setTimeout(resolve, value))
      active -= 1
      return value * 2
    })

    expect(results).toEqual([6, 2, 4, 0])
    expect(maximumActive).toBe(2)
  })
})
