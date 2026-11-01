// 保留原 CSV 顺序、换行折叠和公式注入防护；逐行检查完整输出预算。
export function memoryReviewCsv(rows, maxBytes = Infinity) {
  const header = ['复习时间', '素材库', '来源', '评分', '上次阶段', '下次阶段', '之前忘记次数', '当前忘记次数', '下次复习', '难度', '稳定性天数', '备注', '正面', '答案', '提示', '解析']
  const lines = [header.map(csvCell).join(',')]
  let bytes = Buffer.byteLength('\uFEFF' + lines[0])
  for (const row of rows) {
    const values = [row.reviewed_at, row.group_name, row.source_name, row.rating, row.previous_state, row.next_state,
      row.previous_lapse_count, row.lapse_count, row.next_due_at, Number(row.next_difficulty ?? 0).toFixed(2),
      Number(row.next_stability_days ?? 0).toFixed(2), row.note, row.front, row.answer, row.hint, row.explanation]
    const line = values.map(csvCell).join(',')
    bytes += 1 + Buffer.byteLength(line)
    if (bytes > maxBytes) throw new Error('复习导出超过当前服务容量上限，未生成不完整文件')
    lines.push(line)
  }
  if (bytes > maxBytes) throw new Error('复习导出超过当前服务容量上限，未生成不完整文件')
  return '\uFEFF' + lines.join('\n')
}

function csvCell(value) {
  const text = spreadsheetSafeCell(`${value ?? ''}`.replace(/\r?\n/g, ' '))
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

function spreadsheetSafeCell(value) {
  return /^[\t ]*[=+\-@]/.test(value) ? `'${value}` : value
}