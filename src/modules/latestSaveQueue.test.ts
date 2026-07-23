import { describe, expect, it } from 'vitest'
import { createLatestSaveQueue } from './latestSaveQueue'

describe('latest save queue', () => {
  it('runs saves in order and only exposes the newest response', async () => {
    const order: number[] = []
    const queue = createLatestSaveQueue<number>()
    const first = queue(() => {
      order.push(1)
      return Promise.resolve(1)
    })
    const second = queue(() => {
      order.push(2)
      return Promise.resolve(2)
    })

    await expect(first).resolves.toEqual({ latest: false, value: null })
    await expect(second).resolves.toEqual({ latest: true, value: 2 })
    expect(order).toEqual([1, 2])
  })
})
