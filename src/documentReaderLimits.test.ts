import { unzipTextArchive } from './documentArchive'
import { describe, expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { configuredReaderLimit } from './configuredReaderLimit'
import { assertSpreadsheetArchiveBudget, readEpubDocument } from './documentReaders'

describe('document reader resource limits', () => {
  it('keeps configuration flexible inside a hard safety ceiling', () => {
    expect(configuredReaderLimit(25, 10)).toBe(25)
    expect(configuredReaderLimit(Number.MAX_SAFE_INTEGER, 10)).toBe(40)
    expect(configuredReaderLimit('invalid', 10)).toBe(10)
  })

  it('rejects spreadsheet XML expansion from ZIP metadata before parsing workbook cells', async () => {
    const archive = zipSync({
      'xl/worksheets/sheet1.xml': strToU8('x'.repeat(2048)),
    })

    await expect(assertSpreadsheetArchiveBudget(archive, { maxExpandedXmlBytes: 1024 }))
      .rejects.toThrow('解压后的工作表内容过大')
  })

  it('counts actual text bytes, entries and ignored binary resources independently', async () => {
    const archive = zipSync({ 'a.xml': strToU8('abc'), 'b.html': strToU8('def'), 'image.png': new Uint8Array(20_000) })
    await expect(unzipTextArchive(archive, 6)).resolves.toEqual({ 'a.xml': strToU8('abc'), 'b.html': strToU8('def') })
    await expect(unzipTextArchive(archive, 5)).rejects.toThrow('解压后的文本内容超过')
    await expect(unzipTextArchive(archive, 6, archive.length, 2)).rejects.toThrow('条目超过')
  })

  it('rejects inconsistent size metadata instead of trusting declared text lengths', async () => {
    const archive = zipSync({ 'a.xml': strToU8('document') })
    const view = new DataView(archive.buffer, archive.byteOffset, archive.length)
    const directory = view.getUint32(archive.length - 6, true)
    view.setUint32(directory + 24, 1, true)
    await expect(unzipTextArchive(archive, 4)).rejects.toThrow('解压后的文本内容超过')
  })

  it('deduplicates repeated EPUB spine entries before converting chapters', async () => {
    const archive = zipSync({
      'META-INF/container.xml': strToU8('<container><rootfile full-path="OPS/package.opf"/></container>'),
      'OPS/package.opf': strToU8('<package><metadata><title>书</title></metadata><manifest><item id="c1" href="chapter.xhtml"/></manifest><spine><itemref idref="c1"/><itemref idref="c1"/></spine></package>'),
      'OPS/chapter.xhtml': strToU8('<html><body><p>唯一正文</p></body></html>'),
    })

    const document = await readEpubDocument(archive, 'book.epub')
    expect(document.content.match(/唯一正文/g)).toHaveLength(1)
  })
})
