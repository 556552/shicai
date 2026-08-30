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

  it('waits for in-flight work and stops claiming new tasks after the first failure', async () => {
    const failure = new Error('first task failed')
    const started: number[] = []
    let releaseSecond: () => void = () => undefined
    const secondTask = new Promise<void>((resolve) => {
      releaseSecond = resolve
    })
    let settled = false
    const observed = runBoundedTasks([0, 1, 2], 2, async (value) => {
      started.push(value)
      if (value === 0) throw failure
      await secondTask
      return value
    }).then(
      () => ({ error: null }),
      (error: unknown) => ({ error }),
    ).finally(() => {
      settled = true
    })

    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(started).toEqual([0, 1])
    expect(settled).toBe(false)

    releaseSecond()
    await expect(observed).resolves.toEqual({ error: failure })
    expect(started).toEqual([0, 1])
  })
})
