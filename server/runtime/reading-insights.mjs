const DEFAULT_SUMMARY_MAX_CHARS = 900
const DEFAULT_QUESTION_COUNT = 5
const STOP_WORDS = new Set([
  '一个', '一些', '以及', '因为', '但是', '可以', '可能', '如果', '已经', '这种', '这个', '这些',
  'the', 'and', 'that', 'this', 'with', 'from', 'have', 'will', 'your', 'for', 'are', 'was',
])

export function generateReadingInsights(value, title = '', options = {}) {
  const text = normalizedReadingText(value)
  if (!text) return { summary: '', questions: [] }
  const sentences = readingSentences(text)
  const terms = readingTermFrequencies(text)
  const summaryMaxChars = boundedInteger(options.summaryMaxChars, 240, 2400, DEFAULT_SUMMARY_MAX_CHARS)
  const questionCount = boundedInteger(options.questionCount, 2, 10, DEFAULT_QUESTION_COUNT)
  const summary = selectSummarySentences(sentences, terms, summaryMaxChars)
  const questions = buildReviewQuestions(text, `${title ?? ''}`.trim(), terms, questionCount)
  return { summary, questions }
}

export function normalizedReadingText(value) {
  return `${value ?? ''}`
    .replace(/\r\n?/g, '\n')
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/^```[^\n]*\n?|\n?```$/g, ''))
    .replace(/<[^>]+>/g, ' ')
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function readingSentences(text) {
  const blocks = text.split(/\n+/).map((part) => part.trim()).filter(Boolean)
  const sentences = []
  for (const block of blocks) {
    const parts = block.match(/[^。！？!?；;\n]+[。！？!?；;]?/g) ?? [block]
    for (const part of parts) {
      const sentence = part.trim()
      if (sentence.length >= 12) sentences.push(sentence.slice(0, 600))
    }
  }
  return sentences.length ? sentences.slice(0, 1200) : [text.slice(0, 600)]
}

function readingTermFrequencies(text) {
  const terms = new Map()
  const latinWords = text.toLowerCase().match(/[a-z][a-z0-9_-]{2,}/g) ?? []
  for (const term of latinWords) incrementTerm(terms, term)
  const chineseRuns = text.match(/[\u3400-\u9fff]{2,}/g) ?? []
  for (const run of chineseRuns) {
    for (let index = 0; index < run.length - 1; index += 1) {
      incrementTerm(terms, run.slice(index, index + 2))
    }
  }
  return terms
}

function incrementTerm(terms, term) {
  if (!term || STOP_WORDS.has(term)) return
  terms.set(term, (terms.get(term) ?? 0) + 1)
}

function selectSummarySentences(sentences, terms, maxChars) {
  const ranked = sentences.map((sentence, index) => {
    const sentenceTerms = [
      ...(sentence.toLowerCase().match(/[a-z][a-z0-9_-]{2,}/g) ?? []),
      ...chineseBigrams(sentence),
    ]
    const uniqueTerms = [...new Set(sentenceTerms)].filter((term) => !STOP_WORDS.has(term))
    const termScore = uniqueTerms.reduce((sum, term) => sum + Math.min(8, terms.get(term) ?? 0), 0)
    const positionBonus = index === 0 ? 8 : index < 4 ? 4 : 0
    const lengthPenalty = sentence.length > 260 ? (sentence.length - 260) / 40 : 0
    return { sentence, index, score: termScore / Math.max(4, Math.sqrt(sentence.length)) + positionBonus - lengthPenalty }
  })
  const selected = []
  let usedChars = 0
  for (const entry of ranked.sort((left, right) => right.score - left.score || left.index - right.index)) {
    if (selected.length >= 6) break
    if (usedChars + entry.sentence.length > maxChars && selected.length >= 2) continue
    selected.push(entry)
    usedChars += entry.sentence.length
    if (usedChars >= maxChars) break
  }
  return selected
    .sort((left, right) => left.index - right.index)
    .map((entry) => entry.sentence)
    .join('\n')
    .slice(0, maxChars)
}

function buildReviewQuestions(text, title, terms, count) {
  const questions = []
  const headings = [...text.matchAll(/^(?:第[一二三四五六七八九十百\d]+[章节部分]|[一二三四五六七八九十]+[、.．]|\d+[、.．])?\s*([^\n。！？]{3,40})$/gm)]
    .map((match) => match[1]?.trim())
    .filter(Boolean)
  const keyTerms = [...terms.entries()]
    .filter(([term, frequency]) => frequency >= 2 && term.length >= 2 && !/^\d+$/.test(term))
    .sort((left, right) => right[1] - left[1] || right[0].length - left[0].length)
    .map(([term]) => term)
  if (title) questions.push(`《${title.slice(0, 60)}》试图解决的核心问题是什么？`)
  for (const heading of headings) {
    addUniqueQuestion(questions, `“${heading.slice(0, 36)}”这一部分的主要结论是什么？`, count)
  }
  for (const term of keyTerms) {
    addUniqueQuestion(questions, `文中如何解释“${term}”，它与全文主旨有什么关系？`, count)
  }
  const fallbacks = [
    '请用自己的话概括全文的核心观点。',
    '作者用了哪些关键理由或证据支持主要结论？',
    '哪些概念最容易混淆？它们之间有什么区别？',
    '这篇内容可以如何应用到一个具体情境中？',
    '读完后仍有哪些问题值得继续查证？',
  ]
  for (const question of fallbacks) addUniqueQuestion(questions, question, count)
  return questions.slice(0, count)
}

function addUniqueQuestion(questions, question, limit) {
  if (questions.length >= limit || questions.includes(question)) return
  questions.push(question)
}

function chineseBigrams(text) {
  const output = []
  for (const run of text.match(/[\u3400-\u9fff]{2,}/g) ?? []) {
    for (let index = 0; index < run.length - 1; index += 1) output.push(run.slice(index, index + 2))
  }
  return output
}

function boundedInteger(value, minimum, maximum, fallback) {
  const number = Math.floor(Number(value))
  return Number.isFinite(number) ? Math.min(maximum, Math.max(minimum, number)) : fallback
}
