import { describe, expect, it } from 'vitest'
import { clipboardBackgroundImageFiles } from './backgrounds'

function clipboardData(files: File[], items: Array<{ kind: string; type: string; getAsFile: () => File | null }>) {
  return {
    clipboardData: {
      files,
      items,
    } as unknown as DataTransfer,
  }
}

describe('clipboardBackgroundImageFiles', () => {
  it('imports an image once when clipboard files and items expose the same payload', () => {
    const fileEntry = new File(['image'], 'clipboard.png', { type: 'image/png', lastModified: 1 })
    const itemEntry = new File(['image'], 'different-browser-name.png', { type: 'image/png', lastModified: 2 })

    const files = clipboardBackgroundImageFiles(clipboardData(
      [fileEntry],
      [{ kind: 'file', type: 'image/png', getAsFile: () => itemEntry }],
    ))

    expect(files).toHaveLength(1)
    expect(files[0]?.name).toBe('clipboard.png')
  })

  it('falls back to clipboard items when the files list is empty', () => {
    const itemEntry = new File(['image'], '', { type: 'image/webp', lastModified: 1 })

    const files = clipboardBackgroundImageFiles(clipboardData(
      [],
      [{ kind: 'file', type: 'image/webp', getAsFile: () => itemEntry }],
    ))

    expect(files).toHaveLength(1)
    expect(files[0]?.name).toMatch(/^pasted-background-.+\.webp$/)
  })
})
