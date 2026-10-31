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

  it('reports a failed patch even when another patch is queued, then continues saving', async () => {
    const queue = createLatestSaveQueue<number>()
    const first = queue(() => Promise.reject(new Error('主题保存失败')))
    const second = queue(() => Promise.resolve(2))
    await expect(first).rejects.toThrow('主题保存失败')
    await expect(second).resolves.toEqual({ latest: true, value: 2 })
    await expect(queue(() => Promise.reject(new Error('密度保存失败')))).rejects.toThrow('密度保存失败')
    await expect(queue(() => Promise.resolve(3))).resolves.toEqual({ latest: true, value: 3 })
  })
})
