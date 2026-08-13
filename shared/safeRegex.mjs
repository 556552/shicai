// 中文注释：可配置正则只允许保守子集，避免灾难性回溯阻塞浏览器或 Node 事件循环。
export function isSafeRegexPattern(pattern, maxPatternChars = 240) {
  const source = `${pattern ?? ''}`.trim()
  if (!source || source.length > maxPatternChars) return false
  if (/\\[1-9]/.test(source)) return false
  if (/\(\?(?:=|!|<=|<!)/.test(source)) return false

  const compact = source.replace(/\\./g, '')
  const quantifierSource = compact.replace(/\(\?(?::|<[A-Za-z][A-Za-z0-9_]*>)/g, '(')
  const repeatedGroupWithInnerRepeat = /\((?:[^()[\]]|\[[^\]]*\])*(?:[+*?]|\{\d+(?:,\d*)?})(?:[^()[\]]|\[[^\]]*\])*\)\s*(?:[+*]|\{\d*(?:,\d*)?\})/
  if (repeatedGroupWithInnerRepeat.test(quantifierSource)) return false

  const repeatedAlternationGroup = /\((?:[^()[\]]|\[[^\]]*\])*\|(?:[^()[\]]|\[[^\]]*\])*\)\s*(?:[+*]|\{\d*(?:,\d*)?\})/
  if (repeatedAlternationGroup.test(compact)) return false

  return !/(?:\.\*|\.\+).*(?:\.\*|\.\+)/.test(compact)
}
