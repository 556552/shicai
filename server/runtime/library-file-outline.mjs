export function markdownFileOutline(content) {
  const headings = []
  let fence = ''
  const lines = `${content}`.split(/\r?\n/)
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const fenced = /^\s{0,3}(`{3,}|~{3,})/.exec(line)
    if (fenced) {
      if (!fence) fence = fenced[1][0]
      else if (fenced[1][0] === fence) fence = ''
      continue
    }
    if (fence) continue
    const heading = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
    if (heading) headings.push({ title: heading[2], level: heading[1].length, target: `line:${index + 1}` })
    else if (line.trim() && index + 1 < lines.length && /^\s{0,3}(=+|-+)\s*$/.test(lines[index + 1])) {
      headings.push({ title: line.trim(), level: lines[index + 1].trim()[0] === '=' ? 1 : 2, target: `line:${index + 1}` })
      index += 1
    }
  }
  return hierarchicalFileOutline(headings)
}

// 中文注释：逐项维护祖先栈，完整保留所有层级，跳级标题也不会丢失或被强制压平。
export function hierarchicalFileOutline(headings) {
  const stack = []
  return headings.map((heading, index) => {
    const level = Math.max(1, Number(heading.level) || 1)
    while (stack.length && stack.at(-1).level >= level) stack.pop()
    const item = { id: `outline-${index + 1}`, title: heading.title, level, parentId: stack.at(-1)?.id ?? null, target: heading.target }
    stack.push(item)
    return item
  })
}

export function htmlFileOutline(content) {
  const headings = []
  for (const match of `${content}`.matchAll(/<h([1-6])\b([^>]*)>([\s\S]*?)<\/h\1\s*>/gi)) {
    const id = /\bid\s*=\s*["']([^"']+)["']/i.exec(match[2])?.[1] || `library-heading-${headings.length + 1}`
    const title = match[3].replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').trim()
    headings.push({ title, level: Number(match[1]), target: `#${id}` })
  }
  return hierarchicalFileOutline(headings)
}