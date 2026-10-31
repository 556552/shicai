import assert from 'node:assert/strict'
import test from 'node:test'
import { generateReadingInsights, normalizedReadingText } from './reading-insights.mjs'

test('reading insights generate bounded summaries and review questions locally', () => {
  const source = `
# 间隔复习

间隔复习通过逐渐拉长复习间隔来降低遗忘。主动回忆要求学习者先尝试回答，再查看答案。
当回忆困难时，应缩短下一次复习间隔；当回忆稳定时，可以延长间隔。
稳定性与难度会随着反馈更新，因此固定日程通常不如自适应安排有效。
`
  const result = generateReadingInsights(source, '记忆方法', { summaryMaxChars: 240, questionCount: 4 })

  assert.ok(result.summary.length > 20)
  assert.ok(result.summary.length <= 240)
  assert.equal(result.questions.length, 4)
  assert.match(result.questions[0], /记忆方法/)
  assert.ok(result.questions.every((question) => question.endsWith('？') || question.endsWith('。')))
})

test('reading text normalization removes presentation markup without losing content', () => {
  assert.equal(
    normalizedReadingText('# 标题\r\n\r\n<p>正文</p>\r\n\r\n```text\r\n代码\r\n```'),
    '标题\n\n 正文 \n\n代码',
  )
})


test('reading summaries segment English sentences and do not repeat identical sentences', () => {
  const repeated = 'Retrieval practice improves durable memory.'
  const distinct = 'Sleep supports consolidation and helps preserve new knowledge.'
  const result = generateReadingInsights(`${repeated} ${repeated} ${distinct}`, '', { summaryMaxChars: 240 })
  assert.equal(result.summary.split(repeated).length - 1, 1)
  assert.ok(result.summary.includes(distinct))
})

test('summary budget includes separators and skips sentences that cannot fit intact', () => {
  const first = '甲'.repeat(119) + '。'
  const second = '乙'.repeat(119) + '。'
  const result = generateReadingInsights([first, second].join('\n'), '', { summaryMaxChars: 240 })
  assert.ok(result.summary.length <= 240)
  assert.ok(result.summary.endsWith('。'))
  assert.equal(result.summary, first)
})

test('reading normalization keeps mathematical comparisons as text', () => {
  assert.equal(normalizedReadingText('条件 2 < 3 且 5 > 4，应保留。<b>结论</b>'), '条件 2 < 3 且 5 > 4，应保留。 结论')
})

test('short punctuated English instructions remain in a mixed-length summary', () => {
  const result = generateReadingInsights('Do not mix. Wear gloves. Always follow the manufacturer instructions.')
  assert.ok(result.summary.includes('Do not mix.'))
  assert.ok(result.summary.includes('Wear gloves.'))
})

test('reading normalization preserves variable comparisons and generic type arguments', () => {
  assert.equal(normalizedReadingText('条件 x<y && z>w，应保留。List<T> 是类型。<span>正文</span>'), '条件 x<y && z>w，应保留。List<T> 是类型。 正文')
})
