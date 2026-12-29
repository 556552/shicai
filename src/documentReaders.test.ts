import { describe, expect, it, vi } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { decodeMarkupText } from './documentArchive'
import {
  documentSnapshotMetadata,
  readDocxDocument,
  readEpubDocument,
  readFetchedWebDocument,
  readHtmlDocument,
  readImportDocument,
  readableDocumentFromClipboardText,
} from './documentReaders'

describe('readable document imports', () => {
  it('replaces invalid numeric XML entities without aborting the document', () => {
    expect(decodeMarkupText(`A&#x110000;B&#${55_296};C`)).toBe('A\uFFFDB\uFFFDC')
    expect(decodeMarkupText('&#x10ffff;')).toBe(String.fromCodePoint(0x10FFFF))
  })

  it('extracts DOCX headings, tables, links and core metadata', async () => {
    const archive = zipSync({
      'word/document.xml': strToU8(`
        <w:document xmlns:w="word" xmlns:r="rel"><w:body>
          <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>第一章</w:t></w:r></w:p>
          <w:p><w:hyperlink r:id="rId5"><w:r><w:t>参考资料</w:t></w:r></w:hyperlink></w:p>
          <w:tbl><w:tr><w:tc><w:p><w:r><w:t>名称</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>数量</w:t></w:r></w:p></w:tc></w:tr>
          <w:tr><w:tc><w:p><w:r><w:t>样例</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>2</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
        </w:body></w:document>
      `),
      'word/_rels/document.xml.rels': strToU8(`
        <Relationships><Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/docs"/></Relationships>
      `),
      'docProps/core.xml': strToU8(`
        <cp:coreProperties xmlns:cp="core" xmlns:dc="dc" xmlns:dcterms="terms">
          <dc:title>产品说明</dc:title><dc:creator>张三</dc:creator><dcterms:created>2026-07-01T08:00:00Z</dcterms:created>
        </cp:coreProperties>
      `),
    })

    const document = await readDocxDocument(archive, '说明.docx')

    expect(document.readingMode).toBe(true)
    expect(document.content).toContain('# 产品说明')
    expect(document.content).toContain('# 第一章')
    expect(document.content).toContain('[参考资料](https://example.com/docs)')
    expect(document.content).toContain('| 名称 | 数量 |')
    expect(document.metadata.author).toBe('张三')
    expect(document.metadata.publishedAt).toBe('2026-07-01T08:00:00.000Z')
  })

  it('reads EPUB metadata and follows the package spine', async () => {
    const archive = zipSync({
      'META-INF/container.xml': strToU8('<container><rootfiles><rootfile full-path="OPS/package.opf"/></rootfiles></container>'),
      'OPS/package.opf': strToU8(`
        <package><metadata><dc:title>示例书</dc:title><dc:creator>李四</dc:creator><dc:date>2026-06-15</dc:date>
        <dc:identifier>https://books.example/item/1</dc:identifier></metadata>
        <manifest><item id="c1" href="chapter1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="chapter2.xhtml" media-type="application/xhtml+xml"/></manifest>
        <spine><itemref idref="c2"/><itemref idref="c1"/></spine></package>
      `),
      'OPS/chapter1.xhtml': strToU8('<html><body><h1>第一章</h1><p>正文一</p></body></html>'),
      'OPS/chapter2.xhtml': strToU8('<html><body><h1>第二章</h1><p>正文二</p></body></html>'),
    })

    const document = await readEpubDocument(archive, 'book.epub')

    expect(document.content.indexOf('第二章')).toBeLessThan(document.content.indexOf('第一章'))
    expect(document.metadata.title).toBe('示例书')
    expect(document.metadata.author).toBe('李四')
    expect(document.metadata.sourceUrl).toBe('https://books.example/item/1')
  })

  it('extracts HTML article metadata and turns relative links into source links', () => {
    const document = readHtmlDocument(`
      <html><head><title>回退标题</title><meta property="og:title" content="网页标题">
      <meta name="author" content="作者甲"><meta property="article:published_time" content="2026-07-20T09:30:00+08:00">
      <link rel="canonical" href="https://example.com/articles/1"></head>
      <body><nav>菜单</nav><article><h2>正文</h2><p><a href="/source">资料</a></p></article></body></html>
    `, { fileName: 'article.html', sourceType: 'html' })

    expect(document.content).toContain('# 网页标题')
    expect(document.content).toContain('[资料](https://example.com/source)')
    expect(document.content).not.toContain('菜单')
    expect(document.metadata.author).toBe('作者甲')
    expect(document.metadata.sourceUrl).toBe('https://example.com/articles/1')
  })

  it('keeps requested and final URLs while describing the saved value as the snapshot', async () => {
    const document = await readFetchedWebDocument({
      url: 'https://example.com/old',
      finalUrl: 'https://example.com/new',
      contentType: 'text/html',
      html: '<html><head><title>文章</title></head><body><main><p>正文内容</p></main></body></html>',
      fetchedAt: '2026-07-30T06:00:00Z',
    })
    const metadata = documentSnapshotMetadata(document.metadata, document.content, document.metadata.sourceType)

    expect(document.metadata.requestedUrl).toBe('https://example.com/old')
    expect(document.metadata.sourceUrl).toBe('https://example.com/new')
    expect(metadata.contentSnapshot).toMatchObject({
      format: 'markdown',
      charCount: document.content.length,
      storage: 'material_value',
    })
  })

  it('keeps quoted CSV cells together and requests row-level preview splitting', async () => {
    const document = await readImportDocument(new File([
      'name,note\n"A, B","first line"\nC,second line',
    ], 'rows.csv', { type: 'text/csv' }))

    expect(document.preferredSplitMode).toBe('separator')
    expect(document.content).toContain('A, B\tfirst line')
    expect(document.content.split('\n---\n')).toHaveLength(3)
  })

  it('reports malformed JSON instead of importing it as plain text', async () => {
    await expect(readImportDocument(new File(['{bad'], 'broken.json', { type: 'application/json' })))
      .rejects.toThrow('JSON 文件格式无效')
  })

  it('rejects oversized DOCX and text files before reading browser bytes', async () => {
    const docxArrayBuffer = vi.fn(() => Promise.resolve(new ArrayBuffer(0)))
    const text = vi.fn(() => Promise.resolve('content'))

    await expect(readImportDocument({
      arrayBuffer: docxArrayBuffer,
      lastModified: 0,
      name: 'large.docx',
      size: 1025,
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    } as unknown as File, { maxArchiveBytes: 1024 })).rejects.toThrow('DOCX 压缩文件过大')
    await expect(readImportDocument({
      lastModified: 0,
      name: 'large.json',
      size: 1025,
      text,
      type: 'application/json',
    } as unknown as File, { maxTextBytes: 1024 })).rejects.toThrow('文本文件过大')
    expect(docxArrayBuffer).not.toHaveBeenCalled()
    expect(text).not.toHaveBeenCalled()
  })

  it('bounds structured rows and converted HTML before expensive parsing', async () => {
    await expect(readImportDocument(new File([
      JSON.stringify([{ value: 'first' }, { value: 'second' }]),
    ], 'rows.json', { type: 'application/json' }), { maxStructuredRows: 1 }))
      .rejects.toThrow('JSON 条目数量过多')
    expect(() => readHtmlDocument('<p>正文内容</p>', {
      fileName: 'large.html',
      sourceType: 'html',
    }, { maxTextBytes: 4 })).toThrow('HTML 内容过大')
  })

  it('turns a Netscape bookmark export into one preview block per bookmark', () => {
    const document = readHtmlDocument(`
      <!DOCTYPE NETSCAPE-Bookmark-file-1>
      <DL><DT><A HREF="https://example.com/a" TAGS="work,read">文章 A</A>
      <DT><A HREF="https://example.com/b">文章 B</A></DL>
    `, { fileName: 'bookmarks.html', sourceType: 'html' })

    expect(document.readingMode).toBe(false)
    expect(document.preferredSplitMode).toBe('separator')
    expect(document.content).toContain('## 文章 A')
    expect(document.content).toContain('标签：work、read')
    expect(document.content.split('\n---\n')).toHaveLength(2)
  })

  it('extracts real article content without embedded documents or script text', () => {
    const document = readHtmlDocument(
      '<script>"<article>伪正文</article>"</script ><article><p onclick="bad()">真实正文</p><object>嵌入内容</object><iframe>隐藏内容</iframe ></article>',
      { fileName: 'article.html', sourceType: 'html' },
    )
    expect(document.content).toContain('真实正文')
    expect(document.content).not.toMatch(/伪正文|嵌入内容|隐藏内容|bad/)
  })

  it('imports ChatGPT clipboard Markdown as one readable document', async () => {
    const document = await readableDocumentFromClipboardText(
      '<p>普通扁平正文</p>',
      '# 一、总体要求\n\n坚持通用实现。\n\n$$\\frac{1}{2}$$',
    )
    expect(document.readingMode).toBe(true)
    expect(document.fileName).toBe('剪贴板.md')
    expect(document.content).toContain('# 一、总体要求')
    expect(document.content).toContain('\\frac{1}{2}')
  })

  it('rejects oversized clipboard plaintext before normalizing', async () => {
    const { MAX_RICH_HTML_BYTES } = await import('./richClipboard')
    await expect(readableDocumentFromClipboardText('', 'x'.repeat(MAX_RICH_HTML_BYTES + 1)))
      .rejects.toThrow('剪贴板内容过大')
  })
})
