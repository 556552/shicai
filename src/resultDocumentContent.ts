/** 连续阅读拆出完整首行；Markdown 自带标题时交给原渲染器，避免重复生成标题。 */
export function splitResultDocument(text: string, title: string, raw: boolean) {
  const firstLine = text.split(/\r?\n/, 1)[0]
  const markdownHeading = /^#{1,6}\s+\S/.test(firstLine)
  const heading = raw ? firstLine : markdownHeading ? undefined : title
  const body = heading === firstLine ? text.slice(firstLine.length).replace(/^\r?\n(?:\r?\n)?/, '') : text
  return { heading, body }
}