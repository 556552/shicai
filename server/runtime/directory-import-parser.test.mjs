import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { strToU8, zipSync } from 'fflate'
import {
  applyDirectoryImportRules,
  normalizeDirectoryImportRules,
  parseDirectoryImportFile,
} from './directory-import-parser.mjs'

const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), 'shicai-directory-import-'))
after(() => rm(temporaryDirectory, { recursive: true, force: true }))

test('parses CSV and JSON into independent unified import items', async () => {
  const csvPath = path.join(temporaryDirectory, 'rows.csv')
  const jsonPath = path.join(temporaryDirectory, 'rows.json')
  await writeFile(csvPath, 'name,note\n"A, B","line 1"\nC,line 2')
  await writeFile(jsonPath, JSON.stringify([{ title: '标题', text: '正文' }, { value: '第二条' }]))

  const csv = await parseDirectoryImportFile(csvPath)
  const json = await parseDirectoryImportFile(jsonPath)

  assert.deepEqual(csv.items.map((item) => item.text), ['name\tnote', 'A, B\tline 1', 'C\tline 2'])
  assert.deepEqual(json.items.map((item) => item.text), ['标题\n\n正文', '第二条'])
})

test('parses DOCX and EPUB text archives without OCR', async () => {
  const docxPath = path.join(temporaryDirectory, 'article.docx')
  const epubPath = path.join(temporaryDirectory, 'book.epub')
  await writeFile(docxPath, zipSync({
    'word/document.xml': strToU8('<w:document><w:body><w:p><w:r><w:t>第一段</w:t></w:r></w:p><w:p><w:r><w:t>第二段</w:t></w:r></w:p></w:body></w:document>'),
  }))
  await writeFile(epubPath, zipSync({
    'OEBPS/chapter.xhtml': strToU8('<html><body><h1>章节</h1><p>正文内容</p></body></html>'),
  }))

  assert.match((await parseDirectoryImportFile(docxPath)).content, /第一段[\s\S]*第二段/)
  assert.match((await parseDirectoryImportFile(epubPath)).content, /章节[\s\S]*正文内容/)
})

test('assigns target library and tags with filename, path, and content rules', () => {
  const rules = normalizeDirectoryImportRules([
    { name: '合同', field: 'path', pattern: '/contracts/', targetGroupId: 8, tags: ['合同'] },
    { name: '紧急', field: 'content', matchMode: 'regex', pattern: 'urgent|紧急', targetGroupId: 9, tags: ['紧急'] },
  ])
  const items = applyDirectoryImportRules([
    { title: 'A', text: '普通正文', tags: [], sourceMeta: {} },
    { title: 'B', text: '紧急正文', tags: [], sourceMeta: {} },
  ], {
    fileName: 'notice.txt',
    filePath: '/inbox/contracts/notice.txt',
    content: '普通正文\n紧急正文',
  }, rules)

  assert.equal(items[0].targetGroupId, 8)
  assert.deepEqual(items[0].tags, ['合同'])
  assert.equal(items[1].targetGroupId, 8, '规则按顺序首条命中')
})

test('rejects unsafe directory import regular expressions before execution', () => {
  assert.throws(() => normalizeDirectoryImportRules([
    { name: '危险规则', field: 'content', matchMode: 'regex', pattern: '^(a+)+$', targetGroupId: 8 },
  ]), /正则表达式存在高风险重复匹配/)

  const items = applyDirectoryImportRules([
    { title: '超长内容', text: 'a'.repeat(12_001), tags: [], sourceMeta: {} },
  ], { fileName: 'long.txt', filePath: '/inbox/long.txt' }, [
    { name: '超长匹配', field: 'content', matchMode: 'regex', pattern: '^a{12001}$', targetGroupId: 8 },
  ])
  assert.equal(items[0].targetGroupId, undefined)
})
