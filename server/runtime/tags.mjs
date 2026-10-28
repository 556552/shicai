import { parseJsonStringArray } from '../utils/json.mjs'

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
  return [...tags].sort((left, right) => left.localeCompare(right, 'zh-Hans-CN'))
}

function normalizeTags(tags, ...fallbackParts) {
  const values = Array.isArray(tags)
    ? tags.map((tag) => `${tag}`.trim().toLowerCase()).filter(Boolean)
    : []
  return values.length ? [...new Set(values)].sort((left, right) => left.localeCompare(right, 'zh-Hans-CN')) : extractTags(...fallbackParts)
}

function tagsJsonFromBackup(tags, ...fallbackParts) {
  return JSON.stringify(normalizeTags(tags, ...fallbackParts))
}

function mergedTagsJson(tags, ...fallbackParts) {
  return JSON.stringify(normalizeTags([...normalizeTags(tags), ...extractTags(...fallbackParts)]))
}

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

const TAG_WRITE_BATCH_SIZE = 250

async function syncItemTagsBatch(conn, assignments) {
  const normalizedAssignments = assignments
    .map((assignment) => ({
      targetType: `${assignment.targetType ?? ''}`,
      itemId: Number(assignment.itemId),
      tags: normalizeTags(assignment.tags),
    }))
    .filter((assignment) => assignment.targetType && Number.isInteger(assignment.itemId) && assignment.itemId > 0)
  if (!normalizedAssignments.length) return

  const tagNames = [...new Set(normalizedAssignments.flatMap((assignment) => assignment.tags))]
  for (let start = 0; start < tagNames.length; start += TAG_WRITE_BATCH_SIZE) {
    await conn.query('INSERT IGNORE INTO tags (name) VALUES ?', [
      tagNames.slice(start, start + TAG_WRITE_BATCH_SIZE).map((tag) => [tag]),
    ])
  }

  const tagIds = new Map()
  for (let start = 0; start < tagNames.length; start += TAG_WRITE_BATCH_SIZE) {
    const batch = tagNames.slice(start, start + TAG_WRITE_BATCH_SIZE)
    const [rows] = await conn.query(
      `SELECT id, name FROM tags WHERE name IN (${batch.map(() => '?').join(',')})`,
      batch,
    )
    for (const row of rows) tagIds.set(row.name, Number(row.id))
  }

  const idsByTargetType = new Map()
  for (const assignment of normalizedAssignments) {
    const ids = idsByTargetType.get(assignment.targetType) ?? new Set()
    ids.add(assignment.itemId)
    idsByTargetType.set(assignment.targetType, ids)
  }
  for (const [targetType, idSet] of idsByTargetType) {
    const ids = [...idSet]
    for (let start = 0; start < ids.length; start += TAG_WRITE_BATCH_SIZE) {
      const batch = ids.slice(start, start + TAG_WRITE_BATCH_SIZE)
      await conn.query(
        `DELETE FROM item_tags WHERE target_type = ? AND item_id IN (${batch.map(() => '?').join(',')})`,
        [targetType, ...batch],
      )
    }
  }

  const links = normalizedAssignments.flatMap((assignment) => assignment.tags.flatMap((tag) => {
    const id = tagIds.get(tag)
    return id ? [[assignment.targetType, assignment.itemId, id]] : []
  }))
  for (let start = 0; start < links.length; start += TAG_WRITE_BATCH_SIZE) {
    await conn.query(
      'INSERT IGNORE INTO item_tags (target_type, item_id, tag_id) VALUES ?',
      [links.slice(start, start + TAG_WRITE_BATCH_SIZE)],
    )
  }
}

async function syncItemTags(conn, targetType, itemId, tags) {
  await syncItemTagsBatch(conn, [{ targetType, itemId, tags }])
}

async function syncMaterialGroupTags(conn, groupId) {
  // 先按组清理全部历史关联，避免软删除或空组遗留失效标签。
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
  await syncItemTagsBatch(conn, rows.map((row) => ({
    targetType: 'material',
    itemId: Number(row.id),
    tags: normalizeTags(parseJsonStringArray(row.tags_json), row.title, row.value),
  })))
}

// 移动素材只需同步选中项；按编号分批，避免重建来源和目标整库的标签。
async function syncMaterialItemsTags(conn, ids) {
  const itemIds = [...new Set(ids.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))]
  for (let offset = 0; offset < itemIds.length; offset += TAG_WRITE_BATCH_SIZE) {
    const batch = itemIds.slice(offset, offset + TAG_WRITE_BATCH_SIZE)
    const [rows] = await conn.query(
      `SELECT id, title, value, tags_json FROM material_items
       WHERE id IN (${batch.map(() => '?').join(',')}) AND deleted_at IS NULL`,
      batch,
    )
    await syncItemTagsBatch(conn, rows.map((row) => ({
      targetType: 'material',
      itemId: Number(row.id),
      tags: normalizeTags(parseJsonStringArray(row.tags_json), row.title, row.value),
    })))
  }
}

async function syncQuoteGroupTags(conn, groupId) {
  await conn.execute(
    `DELETE FROM item_tags
     WHERE target_type = 'quote'
       AND item_id IN (SELECT id FROM quote_items WHERE group_id = ?)`,
    [groupId],
  )
  let lastId = 0
  for (;;) {
    const [rows] = await conn.execute(
      `SELECT id, value, tags_json FROM quote_items
       WHERE group_id = ? AND deleted_at IS NULL AND id > ?
       ORDER BY id ASC LIMIT 1000`,
      [groupId, lastId],
    )
    if (!rows.length) break
    await syncItemTagsBatch(conn, rows.map((row) => ({
      targetType: 'quote',
      itemId: Number(row.id),
      tags: normalizeTags(parseJsonStringArray(row.tags_json), row.value),
    })))
    lastId = Number(rows.at(-1).id)
    if (rows.length < 1000) break
  }
}

async function syncQuoteItemsTags(conn, ids) {
  const itemIds = [...new Set(ids.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))]
  for (let offset = 0; offset < itemIds.length; offset += TAG_WRITE_BATCH_SIZE) {
    const batch = itemIds.slice(offset, offset + TAG_WRITE_BATCH_SIZE)
    const [rows] = await conn.query(
      `SELECT q.id, q.value, q.tags_json
       FROM quote_items q
       INNER JOIN quote_groups g ON g.id = q.group_id
       WHERE q.id IN (${batch.map(() => '?').join(',')})
         AND q.deleted_at IS NULL AND g.deleted_at IS NULL`,
      batch,
    )
    await syncItemTagsBatch(conn, rows.map((row) => ({
      targetType: 'quote',
      itemId: Number(row.id),
      tags: normalizeTags(parseJsonStringArray(row.tags_json), row.value),
    })))
  }
}

async function rebuildTagIndex(conn) {
  await conn.query('DELETE FROM item_tags')
  for (const definition of [
    {
      targetType: 'material',
      sql: `SELECT i.id, i.title, i.value, i.tags_json
        FROM material_items i INNER JOIN material_groups g ON g.id = i.group_id
        WHERE i.deleted_at IS NULL AND g.deleted_at IS NULL AND i.id > ? ORDER BY i.id LIMIT 1000`,
    },
    {
      targetType: 'quote',
      sql: `SELECT q.id, NULL AS title, q.value, q.tags_json
        FROM quote_items q INNER JOIN quote_groups g ON g.id = q.group_id
        WHERE q.deleted_at IS NULL AND g.deleted_at IS NULL AND q.id > ? ORDER BY q.id LIMIT 1000`,
    },
  ]) {
    let lastId = 0
    while (true) {
      const [rows] = await conn.query(definition.sql, [lastId])
      if (!rows.length) break
      await syncItemTagsBatch(conn, rows.map((row) => ({
        targetType: definition.targetType,
        itemId: Number(row.id),
        tags: normalizeTags(parseJsonStringArray(row.tags_json), row.title, row.value),
      })))
      lastId = Number(rows.at(-1).id)
    }
  }
}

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
  syncItemTagsBatch,
  syncMaterialGroupTags,
  syncMaterialItemsTags,
  syncQuoteGroupTags,
  syncQuoteItemsTags,
  tagsJsonFromBackup,
}
