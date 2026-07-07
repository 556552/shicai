import { parseJsonStringArray } from '../utils/json.mjs'

// 中文注释：是什么：extractTags 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 extractTags 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function extractTags(...parts) {
  const tags = new Set()
  const pattern = /(^|[\s，,;；])#([A-Za-z0-9_\-\u4e00-\u9fa5]{1,32})/g
  for (const part of parts) {
    const text = `${part ?? ''}`
    let match = pattern.exec(text)
    while (match) {
      tags.add(match[2].toLowerCase())
      match = pattern.exec(text)
    }
    pattern.lastIndex = 0
  }
  // 中文注释：是什么：sort 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 sort 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return [...tags].sort((left, right) => left.localeCompare(right, 'zh-Hans-CN'))
}

// 中文注释：是什么：normalizeTags 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeTags 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeTags(tags, ...fallbackParts) {
  const values = Array.isArray(tags)
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    ? tags.map((tag) => `${tag}`.trim().toLowerCase()).filter(Boolean)
    : []
  // 中文注释：是什么：sort 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 sort 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return values.length ? [...new Set(values)].sort((left, right) => left.localeCompare(right, 'zh-Hans-CN')) : extractTags(...fallbackParts)
}

// 中文注释：是什么：tagsJsonFromBackup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 tagsJsonFromBackup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function tagsJsonFromBackup(tags, ...fallbackParts) {
  return JSON.stringify(normalizeTags(tags, ...fallbackParts))
}

// 中文注释：是什么：mergedTagsJson 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mergedTagsJson 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function mergedTagsJson(tags, ...fallbackParts) {
  return JSON.stringify(normalizeTags([...normalizeTags(tags), ...extractTags(...fallbackParts)]))
}

// 中文注释：是什么：importSourceTags 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 importSourceTags 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function importSourceTags(sourceMeta) {
  const tags = ['导入']
  const sourceLabel = `${sourceMeta?.sourceLabel ?? ''}`.toLowerCase()
  if (sourceLabel.endsWith('.pdf')) tags.push('来源_pdf')
  if (sourceLabel.endsWith('.md') || sourceLabel.endsWith('.markdown')) tags.push('来源_md')
  const pageNumber = Number(sourceMeta?.pageNumber)
  if (Number.isFinite(pageNumber) && pageNumber > 0) tags.push(`第${pageNumber}页`)
  const ocr = sourceMeta?.ocr && typeof sourceMeta.ocr === 'object' ? sourceMeta.ocr : null
  if (ocr) {
    tags.push('来源_ocr')
    const status = `${ocr.status ?? ''}`
    if (status === 'failed') tags.push('OCR失败')
    if (status === 'unsupported') tags.push('OCR不可用')
    if (ocr.needsReview) tags.push('OCR待校对')
    if (ocr.reviewed) tags.push('OCR人工确认')
    const confidence = Number(ocr.confidence)
    if (Number.isFinite(confidence)) tags.push(`OCR置信度${Math.round(Math.max(0, Math.min(1, confidence)) * 100)}`)
  }
  return tags
}

// 中文注释：是什么：tagId 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 tagId 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function tagId(conn, tag) {
  await conn.execute('INSERT IGNORE INTO tags (name) VALUES (?)', [tag])
  const [rows] = await conn.execute('SELECT id FROM tags WHERE name = ? LIMIT 1', [tag])
  return Number(rows[0]?.id)
}

// 中文注释：是什么：syncItemTags 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 syncItemTags 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function syncItemTags(conn, targetType, itemId, tags) {
  const normalized = normalizeTags(tags)
  await conn.execute('DELETE FROM item_tags WHERE target_type = ? AND item_id = ?', [
    targetType,
    itemId,
  ])
  for (const tag of normalized) {
    const id = await tagId(conn, tag)
    if (!id) continue
    await conn.execute(
      'INSERT IGNORE INTO item_tags (target_type, item_id, tag_id) VALUES (?, ?, ?)',
      [targetType, itemId, id],
    )
  }
}

// 中文注释：是什么：syncMaterialGroupTags 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 syncMaterialGroupTags 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function syncMaterialGroupTags(conn, groupId) {
  await conn.execute(
    `DELETE FROM item_tags
     WHERE target_type = 'material'
       AND item_id IN (SELECT id FROM material_items WHERE group_id = ?)`,
    [groupId],
  )
  const [rows] = await conn.execute(
    'SELECT id, title, value, tags_json FROM material_items WHERE group_id = ? AND deleted_at IS NULL',
    [groupId],
  )
  for (const row of rows) {
    await syncItemTags(
      conn,
      'material',
      Number(row.id),
      normalizeTags(parseJsonStringArray(row.tags_json), row.title, row.value),
    )
  }
}

// 中文注释：是什么：syncQuoteGroupTags 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 syncQuoteGroupTags 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function syncQuoteGroupTags(conn, groupId) {
  await conn.execute(
    `DELETE FROM item_tags
     WHERE target_type = 'quote'
       AND item_id IN (SELECT id FROM quote_items WHERE group_id = ?)`,
    [groupId],
  )
  const [rows] = await conn.execute(
    'SELECT id, value, tags_json FROM quote_items WHERE group_id = ? AND deleted_at IS NULL',
    [groupId],
  )
  for (const row of rows) {
    await syncItemTags(
      conn,
      'quote',
      Number(row.id),
      normalizeTags(parseJsonStringArray(row.tags_json), row.value),
    )
  }
}

// 中文注释：是什么：rebuildTagIndex 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 rebuildTagIndex 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function rebuildTagIndex(conn) {
  await conn.query('DELETE FROM item_tags')
  const [materialRows] = await conn.query(`
    SELECT DISTINCT i.group_id
    FROM material_items i
    INNER JOIN material_groups g ON g.id = i.group_id AND g.deleted_at IS NULL
    WHERE i.deleted_at IS NULL
  `)
  for (const row of materialRows) {
    await syncMaterialGroupTags(conn, Number(row.group_id))
  }
  const [quoteRows] = await conn.query(`
    SELECT DISTINCT q.group_id
    FROM quote_items q
    INNER JOIN quote_groups g ON g.id = q.group_id AND g.deleted_at IS NULL
    WHERE q.deleted_at IS NULL
  `)
  for (const row of quoteRows) {
    await syncQuoteGroupTags(conn, Number(row.group_id))
  }
}

// 中文注释：是什么：loadTagStats 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 loadTagStats 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
async function loadTagStats(conn) {
  const [rows] = await conn.query(`
    SELECT
      t.id,
      t.name,
      t.color,
      t.group_name,
      SUM(CASE WHEN it.target_type = 'material' AND mi.id IS NOT NULL THEN 1 ELSE 0 END) AS material_count,
      SUM(CASE WHEN it.target_type = 'quote' AND qi.id IS NOT NULL THEN 1 ELSE 0 END) AS quote_count
    FROM tags t
    LEFT JOIN item_tags it ON it.tag_id = t.id
    LEFT JOIN material_items mi ON mi.id = it.item_id AND it.target_type = 'material' AND mi.deleted_at IS NULL
    LEFT JOIN material_groups mg ON mg.id = mi.group_id AND mg.deleted_at IS NULL
    LEFT JOIN quote_items qi ON qi.id = it.item_id AND it.target_type = 'quote' AND qi.deleted_at IS NULL
    LEFT JOIN quote_groups qg ON qg.id = qi.group_id AND qg.deleted_at IS NULL
    WHERE (it.target_type = 'material' AND mg.id IS NOT NULL)
       OR (it.target_type = 'quote' AND qg.id IS NOT NULL)
    GROUP BY t.id, t.name, t.color, t.group_name
    HAVING material_count > 0 OR quote_count > 0
    ORDER BY material_count + quote_count DESC, t.name ASC
    LIMIT 200
  `)
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return rows.map((row) => ({
    id: Number(row.id),
    name: row.name,
    color: row.color ?? null,
    groupName: row.group_name ?? null,
    materialCount: Number(row.material_count ?? 0),
    quoteCount: Number(row.quote_count ?? 0),
  }))
}

export {
  extractTags,
  importSourceTags,
  loadTagStats,
  mergedTagsJson,
  normalizeTags,
  rebuildTagIndex,
  syncItemTags,
  syncMaterialGroupTags,
  syncQuoteGroupTags,
  tagsJsonFromBackup,
}
