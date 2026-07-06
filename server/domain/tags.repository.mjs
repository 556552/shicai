const TAG_NAME_PATTERN = /^[A-Za-z0-9_\-\u4e00-\u9fa5]{1,32}$/
const TAG_CENTER_MAX_LIMIT = 500

export function createTagsRepository(ctx) {
  const {
    actorLabel,
    appData,
    normalizeTags,
    syncItemTags,
    withConfiguredConn,
    writeOperationJournal,
  } = ctx

  return {
    // 中文注释：是什么：load_tag_center 的后端命令；为什么：标签中心需要读取跨素材/语录的全局统计；用处：前端搜索、筛选和展示标签健康度；目的：避免前端从分页素材里拼不完整统计。
    async load_tag_center(payload = {}) {
      return withConfiguredConn((conn) => loadTagCenter(conn, payload))
    },

    async rename_tag(payload = {}, req) {
      const name = normalizeTagName(payload.name, '原标签')
      const newName = normalizeTagName(payload.newName, '新标签')
      if (name === newName) return unchangedResult(appData, payload.groupId, '标签名称没有变化')
      return withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          await assertTagExists(conn, name)
          if (await tagExists(conn, newName)) throw new Error(`标签已存在：#${newName}`)
          const affectedItems = await loadAffectedTagItems(conn, [name], normalizeTags)
          await conn.execute('UPDATE tags SET name = ? WHERE name = ?', [newName, name])
          const changedItemCount = await rewriteAffectedItems(conn, affectedItems, (tags) =>
            normalizeTags(tags.map((tag) => tag === name ? newName : tag)),
          )
          await writeOperationJournal(conn, {
            action: 'rename_tag',
            targetType: 'tag',
            actorLabel: actorLabel(req, payload),
            reversible: false,
            summary: `标签 #${name} 已重命名为 #${newName}`,
            before: { name },
            after: { name: newName, changedItemCount },
          })
          await conn.commit()
          return { message: `标签已重命名：#${newName}`, data: await appData(payload.groupId ?? null) }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async merge_tags(payload = {}, req) {
      const sourceName = normalizeTagName(payload.sourceName ?? payload.name, '源标签')
      const targetName = normalizeTagName(payload.targetName, '目标标签')
      if (sourceName === targetName) return unchangedResult(appData, payload.groupId, '源标签和目标标签相同')
      return withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          await assertTagExists(conn, sourceName)
          await conn.execute('INSERT IGNORE INTO tags (name) VALUES (?)', [targetName])
          const affectedItems = await loadAffectedTagItems(conn, [sourceName], normalizeTags)
          const changedItemCount = await rewriteAffectedItems(conn, affectedItems, (tags) =>
            normalizeTags(tags.map((tag) => tag === sourceName ? targetName : tag)),
          )
          await conn.execute('DELETE FROM tags WHERE name = ?', [sourceName])
          await writeOperationJournal(conn, {
            action: 'merge_tags',
            targetType: 'tag',
            actorLabel: actorLabel(req, payload),
            reversible: false,
            summary: `标签 #${sourceName} 已合并到 #${targetName}`,
            before: { name: sourceName },
            after: { name: targetName, changedItemCount },
          })
          await conn.commit()
          return { message: `标签已合并到 #${targetName}`, data: await appData(payload.groupId ?? null) }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async delete_tag(payload = {}, req) {
      const name = normalizeTagName(payload.name, '标签')
      return withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          await assertTagExists(conn, name)
          const affectedItems = await loadAffectedTagItems(conn, [name], normalizeTags)
          const changedItemCount = await rewriteAffectedItems(conn, affectedItems, (tags) =>
            normalizeTags(tags.filter((tag) => tag !== name)),
          )
          await conn.execute('DELETE FROM tags WHERE name = ?', [name])
          await writeOperationJournal(conn, {
            action: 'delete_tag',
            targetType: 'tag',
            actorLabel: actorLabel(req, payload),
            reversible: false,
            summary: `标签 #${name} 已删除`,
            before: { name, changedItemCount },
            after: { deleted: true },
          })
          await conn.commit()
          return { message: `标签已删除：#${name}`, data: await appData(payload.groupId ?? null) }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },
  }

  async function rewriteAffectedItems(conn, affectedItems, transformTags) {
    let changedItemCount = 0
    for (const item of affectedItems) {
      const nextTags = transformTags(item.tags)
      const table = item.targetType === 'quote' ? 'quote_items' : 'material_items'
      await conn.execute(`UPDATE ${table} SET tags_json = ? WHERE id = ?`, [
        JSON.stringify(nextTags),
        item.itemId,
      ])
      await syncItemTags(conn, item.targetType, item.itemId, nextTags)
      changedItemCount += 1
    }
    return changedItemCount
  }
}

async function loadTagCenter(conn, payload = {}) {
  const query = normalizeTagCenterQuery(payload)
  const searchSql = query.searchTerm ? "WHERE LOWER(t.name) LIKE ? ESCAPE '\\\\'" : ''
  const params = query.searchTerm ? [`%${escapeLike(query.searchTerm)}%`] : []
  const summarySql = `
    SELECT
      t.id,
      t.name,
      COUNT(DISTINCT CASE WHEN it.target_type = 'material' AND mg.id IS NOT NULL THEN mi.id END) AS material_count,
      COUNT(DISTINCT CASE WHEN it.target_type = 'quote' AND qg.id IS NOT NULL THEN qi.id END) AS quote_count,
      COUNT(DISTINCT CASE WHEN it.target_type = 'material' AND mg.id IS NOT NULL THEN mi.group_id END) AS material_group_count,
      COUNT(DISTINCT CASE WHEN it.target_type = 'quote' AND qg.id IS NOT NULL THEN qi.group_id END) AS quote_group_count
    FROM tags t
    LEFT JOIN item_tags it ON it.tag_id = t.id
    LEFT JOIN material_items mi ON mi.id = it.item_id AND it.target_type = 'material' AND mi.deleted_at IS NULL
    LEFT JOIN material_groups mg ON mg.id = mi.group_id AND mg.deleted_at IS NULL
    LEFT JOIN quote_items qi ON qi.id = it.item_id AND it.target_type = 'quote' AND qi.deleted_at IS NULL
    LEFT JOIN quote_groups qg ON qg.id = qi.group_id AND qg.deleted_at IS NULL
    ${searchSql}
    GROUP BY t.id, t.name
  `
  const sourceHaving = {
    all: '1 = 1',
    material: 'material_count > 0',
    quote: 'quote_count > 0',
    mixed: 'material_count > 0 AND quote_count > 0',
  }[query.source] ?? '1 = 1'
  const filteredSql = `
    SELECT *
    FROM (${summarySql}) tag_summary
    WHERE ${sourceHaving}
  `
  const [[countRow]] = await conn.query(
    `SELECT
       COUNT(*) AS total,
       COALESCE(SUM(material_count), 0) AS material_count,
       COALESCE(SUM(quote_count), 0) AS quote_count
     FROM (${filteredSql}) tag_count`,
    params,
  )
  const [rows] = await conn.query(
    `SELECT *
     FROM (${filteredSql}) tag_rows
     ORDER BY material_count + quote_count DESC, name ASC
     LIMIT ${query.limit}`,
    params,
  )
  return {
    tags: rows.map(tagCenterRow),
    total: Number(countRow?.total ?? 0),
    summary: {
      materialCount: Number(countRow?.material_count ?? 0),
      quoteCount: Number(countRow?.quote_count ?? 0),
    },
  }
}

function tagCenterRow(row) {
  const materialCount = Number(row.material_count ?? 0)
  const quoteCount = Number(row.quote_count ?? 0)
  return {
    name: row.name,
    materialCount,
    quoteCount,
    materialGroupCount: Number(row.material_group_count ?? 0),
    quoteGroupCount: Number(row.quote_group_count ?? 0),
    totalCount: materialCount + quoteCount,
  }
}

function normalizeTagCenterQuery(payload) {
  const source = ['all', 'material', 'quote', 'mixed'].includes(payload.source)
    ? payload.source
    : 'all'
  return {
    limit: Math.min(TAG_CENTER_MAX_LIMIT, Math.max(1, Math.floor(Number(payload.limit) || 240))),
    searchTerm: `${payload.searchTerm ?? ''}`.trim().replace(/^#+/, '').toLowerCase().slice(0, 64),
    source,
  }
}

function normalizeTagName(value, label) {
  const name = `${value ?? ''}`.trim().replace(/^#+/, '').toLowerCase()
  if (!TAG_NAME_PATTERN.test(name)) throw new Error(`${label}格式不正确`)
  return name
}

async function tagExists(conn, name) {
  const [rows] = await conn.execute('SELECT id FROM tags WHERE name = ? LIMIT 1', [name])
  return Boolean(rows.length)
}

async function assertTagExists(conn, name) {
  if (!(await tagExists(conn, name))) throw new Error(`标签不存在：#${name}`)
}

async function loadAffectedTagItems(conn, tagNames, normalizeTags) {
  const tags = tagNames.map((tag) => normalizeTagName(tag, '标签'))
  if (!tags.length) return []
  const placeholders = tags.map(() => '?').join(',')
  const [rows] = await conn.query(
    `SELECT all_it.target_type, all_it.item_id, all_t.name
     FROM item_tags matched_it
     INNER JOIN tags matched_t ON matched_t.id = matched_it.tag_id AND matched_t.name IN (${placeholders})
     INNER JOIN item_tags all_it ON all_it.target_type = matched_it.target_type AND all_it.item_id = matched_it.item_id
     INNER JOIN tags all_t ON all_t.id = all_it.tag_id
     LEFT JOIN material_items mi ON mi.id = all_it.item_id AND all_it.target_type = 'material' AND mi.deleted_at IS NULL
     LEFT JOIN material_groups mg ON mg.id = mi.group_id AND mg.deleted_at IS NULL
     LEFT JOIN quote_items qi ON qi.id = all_it.item_id AND all_it.target_type = 'quote' AND qi.deleted_at IS NULL
     LEFT JOIN quote_groups qg ON qg.id = qi.group_id AND qg.deleted_at IS NULL
     WHERE (all_it.target_type = 'material' AND mg.id IS NOT NULL)
        OR (all_it.target_type = 'quote' AND qg.id IS NOT NULL)
     GROUP BY all_it.target_type, all_it.item_id, all_t.name
     ORDER BY all_it.target_type, all_it.item_id, all_t.name`,
    tags,
  )
  const byItem = new Map()
  for (const row of rows) {
    const key = `${row.target_type}:${row.item_id}`
    const item = byItem.get(key) ?? {
      itemId: Number(row.item_id),
      tags: [],
      targetType: row.target_type,
    }
    item.tags.push(row.name)
    byItem.set(key, item)
  }
  return [...byItem.values()].map((item) => ({
    ...item,
    tags: normalizeTags(item.tags),
  }))
}

function escapeLike(value) {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`)
}

async function unchangedResult(appData, groupId, message) {
  return { message, data: await appData(groupId ?? null) }
}
