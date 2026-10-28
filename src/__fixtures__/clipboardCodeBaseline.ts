// 优化前的代码保护逻辑，锁定围栏容器与代码字节的差分行为。
export function protectMarkdownCode(text: string) {
  let prefix = '\uE000clipboard-code-'
  while (text.includes(prefix)) prefix += '-'
  const parts: string[] = []
  const protect = (value: string) => `${prefix}${parts.push(value) - 1}\uE001`
  const lines = text.split('\n')
  const output: string[] = []
  const prose: string[] = []
  let inlineMarker = 0
  const indentedPrefix = (line: string) => /^(?:[ \t]{0,3}>[ \t]?)*(?: {4}|\t)/.exec(line)?.[0]
  const blankLine = (line: string) => /^[ \t]*(?:>[ \t]*)*\r?$/.test(line)
  const flushProse = () => {
    if (!prose.length) return
    // Code spans can cross a soft line break; exact runs avoid pairing part of a longer delimiter.
    output.push(prose.join('\n').replace(/(?<!`)(`+)(?!`)([\s\S]*?)\1(?!`)/g, (match, marker: string, content: string, offset: number, source: string) => {
      let escaped = 0
      while (source[offset - escaped - 1] === '\\') escaped += 1
      return escaped % 2 ? match : `${marker}${protect(content)}${marker}`
    }))
    prose.length = 0
    inlineMarker = 0
  }
  for (let index = 0; index < lines.length; index += 1) {
    // Retain quote/list containers as written; their fenced bodies must stay opaque to prose repair.
    const opening = /^((?:(?:[ \t]*>[ \t]?)|(?:[ \t]*(?:[-+*]|\d+[.)])[ \t]+))*[ \t]*)(`{3,}|~{3,})(.*)$/.exec(lines[index])
    if (opening && !(opening[2][0] === '`' && opening[3].includes('`'))) {
      flushProse()
      const marker = opening[2]
      const quoteDepth = (opening[1].match(/>/g) ?? []).length
      const closing = new RegExp(`^(?:[ \\t]*>[ \\t]?){${quoteDepth}}[ \\t]*${marker[0]}{${marker.length},}[ \\t]*\\r?$`)
      let end = index + 1
      while (end < lines.length && !closing.test(lines[end])) end += 1
      output.push(lines[index])
      if (end > index + 1) output.push(protect(lines.slice(index + 1, end).join('\n')))
      if (end < lines.length) output.push(lines[end])
      index = end
      continue
    }
    const indentation = indentedPrefix(lines[index])
    // An indented continuation of a paragraph may belong to a multiline code span.
    if (indentation && !inlineMarker) {
      flushProse()
      let end = index + 1
      while (end < lines.length && (indentedPrefix(lines[end]) || blankLine(lines[end]))) end += 1
      output.push(`${indentation}${protect(lines.slice(index, end).join('\n').slice(indentation.length))}`)
      index = end - 1
      continue
    }
    prose.push(lines[index])
    // Track only the delimiter while buffering prose, so indented soft breaks stay in the span.
    for (const run of lines[index].matchAll(/`+/g)) {
      if (inlineMarker) { if (run[0].length === inlineMarker) inlineMarker = 0; continue }
      let escaped = 0
      while (lines[index][run.index - escaped - 1] === '\\') escaped += 1
      if (!(escaped % 2)) inlineMarker = run[0].length
    }
  }
  flushProse()
  return {
    text: output.join('\n'),
    restore: (value: string) => value.replace(new RegExp(`${prefix}(\\d+)\uE001`, 'g'), (_match, index: string) => parts[Number(index)]),
  }
}