import { describe, expect, it } from 'vitest'
import { clipboardBackgroundImageFiles } from './backgrounds'

// 中文注释：是什么：clipboardData 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clipboardData 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function clipboardData(files: File[], items: Array<{ kind: string; type: string; getAsFile: () => File | null }>) {
  return {
    clipboardData: {
      files,
      items,
    } as unknown as DataTransfer,
  }
}

describe('clipboardBackgroundImageFiles', /* 中文注释：是什么：describe 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ () => {
  it('imports an image once when clipboard files and items expose the same payload', /* 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ () => {
    const fileEntry = new File(['image'], 'clipboard.png', { type: 'image/png', lastModified: 1 })
    const itemEntry = new File(['image'], 'different-browser-name.png', { type: 'image/png', lastModified: 2 })

    const files = clipboardBackgroundImageFiles(clipboardData(
      [fileEntry],
      // 中文注释：是什么：getAsFile 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 getAsFile 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      [{ kind: 'file', type: 'image/png', getAsFile: () => itemEntry }],
    ))

    expect(files).toHaveLength(1)
    expect(files[0]?.name).toBe('clipboard.png')
  })

  it('falls back to clipboard items when the files list is empty', /* 中文注释：是什么：it 的测试回调；为什么：测试回调定义验收场景、准备步骤和断言边界；用处：执行当前测试用例或测试分组的验证流程；目的：让大量测试中的场景意图和失败定位更清楚。*/ () => {
    const itemEntry = new File(['image'], '', { type: 'image/webp', lastModified: 1 })

    const files = clipboardBackgroundImageFiles(clipboardData(
      [],
      // 中文注释：是什么：getAsFile 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 getAsFile 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
      [{ kind: 'file', type: 'image/webp', getAsFile: () => itemEntry }],
    ))

    expect(files).toHaveLength(1)
    expect(files[0]?.name).toMatch(/^pasted-background-.+\.webp$/)
  })
})
