import { parseJsonStringArray } from '../utils/json.mjs'
import { loadObjectVersionSnapshot } from '../runtime/object-versions.mjs'

const TAG_NAME_PATTERN = /^[A-Za-z0-9_\-\u4e00-\u9fa5]{1,32}$/
const TAG_COLOR_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i
const TAG_CENTER_MAX_LIMIT = 500
const AUTO_TAG_SOURCE_TYPES = new Set(['all', 'material', 'quote'])
const AUTO_TAG_MATCH_MODES = new Set(['contains', 'starts_with', 'ends_with', 'equals', 'tagless'])
const TAG_UPDATE_BATCH_SIZE = 200
// 自动打标签要遍历全库内容，按主键游标分批读取把峰值内存压到单批大小。
const AUTO_TAG_SCAN_BATCH_SIZE = 500

async function updateTaggedItemsBatch(conn, assignments) {
  const updatedAssignments = []
  for (const targetType of ['material', 'quote']) {
    const table = targetType === 'quote' ? 'quote_items' : 'material_items'
    const targetAssignments = assignments.filter((item) => item.targetType === targetType)
    for (let offset = 0; offset < targetAssignments.length; offset += TAG_UPDATE_BATCH_SIZE) {
      const batch = targetAssignments.slice(offset, offset + TAG_UPDATE_BATCH_SIZE)
      const caseSql = batch.map(() => 'WHEN ? THEN ?').join(' ')
      const caseParams = batch.flatMap((item) => [item.itemId, JSON.stringify(item.tags)])
      const ids = batch.map((item) => item.itemId)
      const revisionConditions = batch.map(() => '(id = ? AND revision = ?)').join(' OR ')
      // 中文注释：CASE 批量更新同时适用 MySQL/SQLite，并保留每条素材的独立标签结果与 revision 语义。
      await conn.execute(
        `UPDATE ${table}
         SET tags_json = CASE id ${caseSql} ELSE tags_json END,
             revision = revision + 1
         WHERE ${revisionConditions}`,
        [...caseParams, ...batch.flatMap((item) => [item.itemId, item.revision])],
      )
      // 中文注释：锁定回读使用当前读，排除扫描与写入之间已被其他请求更新的行，标签索引只同步实际成功项。
      const [rows] = await conn.query(
        `SELECT id, revision, tags_json FROM ${table}
         WHERE id IN (${ids.map(() => '?').join(', ')}) FOR UPDATE`,
        ids,
      )
      const assignmentById = new Map(batch.map((item) => [item.itemId, item]))
      for (const row of rows) {
        const assignment = assignmentById.get(Number(row.id))
        if (!assignment) continue
        if (Number(row.revision) !== Number(assignment.revision) + 1) continue
        if (`${row.tags_json ?? ''}` !== JSON.stringify(assignment.tags)) continue
        updatedAssignments.push(assignment)
      }
    }
  }
  return updatedAssignments
}

export function createTagsRepository(ctx) {
  const {
    actorLabel,
    appData,
    normalizeTags,
    sourceDeviceLabel,
    syncItemTagsBatch,
    withConfiguredConn,
    writeDataVersion,
    writeOperationJournal,
  } = ctx

  return {
    async load_tag_center(payload = {}) {
      return withConfiguredConn((conn) => loadTagCenter(conn, payload))
    },

    async load_tag_suggestions(payload = {}) {
      return withConfiguredConn(async (conn) => {
        const result = await loadTagCenter(conn, { ...payload, source: 'all', limit: payload.limit ?? 40 })
        return result.tags
      })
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
          const changedRuleCount = await rewriteAutoTagRuleTargets(conn, normalizeTags, (tags) =>
            tags.map((tag) => tag === name ? newName : tag),
          )
          await writeOperationJournal(conn, {
            action: 'rename_tag',
            targetType: 'tag',
            actorLabel: actorLabel(req, payload),
            reversible: false,
            summary: `标签 #${name} 已重命名为 #${newName}`,
            before: { name },
            after: { name: newName, changedItemCount, changedRuleCount },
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
          await conn.execute(
            `INSERT IGNORE INTO tags (name, color, group_name)
             SELECT ?, color, group_name FROM tags WHERE name = ?`,
            [targetName, sourceName],
          )
          const affectedItems = await loadAffectedTagItems(conn, [sourceName], normalizeTags)
          const changedItemCount = await rewriteAffectedItems(conn, affectedItems, (tags) =>
            normalizeTags(tags.map((tag) => tag === sourceName ? targetName : tag)),
          )
          const changedRuleCount = await rewriteAutoTagRuleTargets(conn, normalizeTags, (tags) =>
            tags.map((tag) => tag === sourceName ? targetName : tag),
          )
          await conn.execute('DELETE FROM tags WHERE name = ?', [sourceName])
          await writeOperationJournal(conn, {
            action: 'merge_tags',
            targetType: 'tag',
            actorLabel: actorLabel(req, payload),
            reversible: false,
            summary: `标签 #${sourceName} 已合并到 #${targetName}`,
            before: { name: sourceName },
            after: { name: targetName, changedItemCount, changedRuleCount },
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
          const changedRuleCount = await rewriteAutoTagRuleTargets(conn, normalizeTags, (tags) =>
            tags.filter((tag) => tag !== name),
          )
          await conn.execute('DELETE FROM tags WHERE name = ?', [name])
          await writeOperationJournal(conn, {
            action: 'delete_tag',
            targetType: 'tag',
            actorLabel: actorLabel(req, payload),
            reversible: false,
            summary: `标签 #${name} 已删除`,
            before: { name, changedItemCount, changedRuleCount },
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

    async update_tag_meta(payload = {}, req) {
      const name = normalizeTagName(payload.name, '标签')
      const color = normalizeTagColor(payload.color)
      const groupName = normalizeTagGroup(payload.groupName ?? payload.group_name)
      return withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          await assertTagExists(conn, name)
          await conn.execute('UPDATE tags SET color = ?, group_name = ? WHERE name = ?', [color, groupName, name])
          await writeOperationJournal(conn, {
            action: 'update_tag_meta',
            targetType: 'tag',
            actorLabel: actorLabel(req, payload),
            reversible: false,
            summary: `标签 #${name} 元信息已更新`,
            before: { name },
            after: { color, groupName },
          })
          await conn.commit()
          return { message: `标签元信息已更新：#${name}`, data: await appData(payload.groupId ?? null) }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async cleanup_unused_tags(payload = {}, req) {
      return withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          const [invalidResult] = await conn.query(`
            DELETE it FROM item_tags it
            LEFT JOIN material_items mi ON mi.id = it.item_id AND it.target_type = 'material' AND mi.deleted_at IS NULL
            LEFT JOIN material_groups mg ON mg.id = mi.group_id AND mg.deleted_at IS NULL
            LEFT JOIN quote_items qi ON qi.id = it.item_id AND it.target_type = 'quote' AND qi.deleted_at IS NULL
            LEFT JOIN quote_groups qg ON qg.id = qi.group_id AND qg.deleted_at IS NULL
            WHERE (it.target_type = 'material' AND (mi.id IS NULL OR mg.id IS NULL))
               OR (it.target_type = 'quote' AND (qi.id IS NULL OR qg.id IS NULL))
               OR it.target_type NOT IN ('material', 'quote')
          `)
          const [tagResult] = await conn.query(`
            DELETE t FROM tags t
            LEFT JOIN item_tags it ON it.tag_id = t.id
            WHERE it.tag_id IS NULL
          `)
          const deletedCount = Number(tagResult.affectedRows ?? 0)
          const staleReferenceCount = Number(invalidResult.affectedRows ?? 0)
          await writeOperationJournal(conn, {
            action: 'cleanup_unused_tags',
            targetType: 'tag',
            actorLabel: actorLabel(req, payload),
            reversible: false,
            summary: `已清理 ${deletedCount} 个未使用标签`,
            before: { staleReferenceCount },
            after: { deletedCount },
          })
          await conn.commit()
          return {
            message: `已清理 ${deletedCount} 个未使用标签`,
            data: await appData(payload.groupId ?? null),
          }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async list_auto_tag_rules() {
      return withConfiguredConn((conn) => loadAutoTagRules(conn))
    },

    async save_auto_tag_rule(payload = {}, req) {
      const rule = normalizeAutoTagRulePayload(payload, normalizeTags)
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const before = rule.id ? await loadObjectVersionSnapshot(conn, 'auto_tag_rule', rule.id) : null
        await conn.beginTransaction()
        try {
          if (rule.id) {
            if (!(await autoTagRuleExists(conn, rule.id))) throw new Error('自动打标签规则不存在')
            await conn.execute(
              `UPDATE auto_tag_rules
               SET name = ?, source_type = ?, match_mode = ?, pattern = ?, target_tags_json = ?, enabled = ?, priority = ?
               WHERE id = ?`,
              [
                rule.name,
                rule.sourceType,
                rule.matchMode,
                rule.pattern,
                JSON.stringify(rule.targetTags),
                rule.enabled ? 1 : 0,
                rule.priority,
                rule.id,
              ],
            )
          } else {
            const [result] = await conn.execute(
              `INSERT INTO auto_tag_rules (name, source_type, match_mode, pattern, target_tags_json, enabled, priority)
               VALUES (?, ?, ?, ?, ?, ?, ?)`,
              [
                rule.name,
                rule.sourceType,
                rule.matchMode,
                rule.pattern,
                JSON.stringify(rule.targetTags),
                rule.enabled ? 1 : 0,
                rule.priority,
              ],
            )
            rule.id = Number(result.insertId)
          }
          const after = await loadObjectVersionSnapshot(conn, 'auto_tag_rule', rule.id)
          await writeDataVersion(conn, 'auto_tag_rule', rule.id, 'save_auto_tag_rule', before, after, null, actor, {
            sourceDevice: sourceDeviceLabel(req, payload),
            targetKey: rule.id,
            targetLabel: rule.name,
          })
          await writeOperationJournal(conn, {
            action: 'save_auto_tag_rule',
            targetType: 'tag',
            actorLabel: actor,
            reversible: false,
            summary: `自动打标签规则已保存：${rule.name}`,
            before: { id: payload.id ?? null },
            after: { ...rule },
          })
          await conn.commit()
          return { message: `自动打标签规则已保存：${rule.name}`, data: await appData(payload.groupId ?? null) }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async delete_auto_tag_rule(payload = {}, req) {
      const id = normalizePositiveId(payload.id, '自动打标签规则')
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const before = await loadObjectVersionSnapshot(conn, 'auto_tag_rule', id)
        await conn.beginTransaction()
        try {
          const [result] = await conn.execute('DELETE FROM auto_tag_rules WHERE id = ?', [id])
          if (!Number(result.affectedRows ?? 0)) throw new Error('自动打标签规则不存在')
          await writeDataVersion(conn, 'auto_tag_rule', id, 'delete_auto_tag_rule', before, { deleted: true }, null, actor, {
            sourceDevice: sourceDeviceLabel(req, payload),
            targetKey: id,
            targetLabel: before?.name,
          })
          await writeOperationJournal(conn, {
            action: 'delete_auto_tag_rule',
            targetType: 'tag',
            actorLabel: actor,
            reversible: false,
            summary: `自动打标签规则已删除：${id}`,
            before: { id },
            after: { deleted: true },
          })
          await conn.commit()
          return { message: '自动打标签规则已删除', data: await appData(payload.groupId ?? null) }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async apply_auto_tag_rules(payload = {}, req) {
      return withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          const rules = (await loadAutoTagRules(conn)).filter((rule) => rule.enabled && rule.targetTags.length)
          const result = await applyAutoTagRulesToItems(conn, rules, normalizeTags, syncItemTagsBatch)
          await writeOperationJournal(conn, {
            action: 'apply_auto_tag_rules',
            targetType: 'tag',
            actorLabel: actorLabel(req, payload),
            reversible: false,
            summary: `自动打标签已应用到 ${result.changedItemCount} 条内容`,
            before: { ruleCount: rules.length },
            after: result,
          })
          await conn.commit()
          return {
            message: `自动打标签已应用到 ${result.changedItemCount} 条内容`,
            data: await appData(payload.groupId ?? null),
          }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },
  }

  async function rewriteAffectedItems(conn, affectedItems, transformTags) {
    const assignments = affectedItems.map((item) => ({
      targetType: item.targetType,
      itemId: item.itemId,
      revision: item.revision,
      tags: transformTags(item.tags),
    }))
    const updatedAssignments = await updateTaggedItemsBatch(conn, assignments)
    if (updatedAssignments.length !== assignments.length) {
      const error = new Error('标签关联内容已在其他设备更新，请重试')
      error.statusCode = 409
      error.code = 'REVISION_CONFLICT'
      throw error
    }
    await syncItemTagsBatch(conn, updatedAssignments)
    return updatedAssignments.length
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
      t.color,
      t.group_name,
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
    GROUP BY t.id, t.name, t.color, t.group_name
  `
  const sourceHaving = {
    all: '1 = 1',
    material: 'material_count > 0',
    quote: 'quote_count > 0',
    mixed: 'material_count > 0 AND quote_count > 0',
    unused: 'material_count = 0 AND quote_count = 0',
  }[query.source] ?? '1 = 1'
  const filteredSql = `
    SELECT *
    FROM (${summarySql}) tag_summary
    WHERE ${sourceHaving}
  `
  const [rows] = await conn.query(
    `SELECT *,
       COUNT(*) OVER () AS total_count,
       COALESCE(SUM(material_count) OVER (), 0) AS summary_material_count,
       COALESCE(SUM(quote_count) OVER (), 0) AS summary_quote_count
     FROM (${filteredSql}) tag_rows
     ORDER BY material_count + quote_count DESC, name ASC
     LIMIT ${query.limit}`,
    params,
  )
  const summaryRow = rows[0]
  return {
    tags: rows.map(tagCenterRow),
    total: Number(summaryRow?.total_count ?? 0),
    summary: {
      materialCount: Number(summaryRow?.summary_material_count ?? 0),
      quoteCount: Number(summaryRow?.summary_quote_count ?? 0),
    },
  }
}

async function loadAutoTagRules(conn) {
  const [rows] = await conn.query(`
    SELECT id, name, source_type, match_mode, pattern, target_tags_json, enabled, priority, created_at, updated_at
    FROM auto_tag_rules
    ORDER BY priority ASC, id ASC
  `)
  return rows.map(autoTagRuleRow)
}

async function applyAutoTagRulesToItems(conn, rules, normalizeTags, syncItemTagsBatch) {
  let changedItemCount = 0
  let addedTagCount = 0
  const targets = [
    {
      targetType: 'material',
      sql: `
        SELECT i.id, i.revision, i.title, i.value, i.tags_json
        FROM material_items i
        INNER JOIN material_groups g ON g.id = i.group_id AND g.deleted_at IS NULL
        WHERE i.deleted_at IS NULL AND i.id > ?
        ORDER BY i.id ASC
        LIMIT ${AUTO_TAG_SCAN_BATCH_SIZE}
      `,
    },
    {
      targetType: 'quote',
      sql: `
        SELECT i.id, i.revision, NULL AS title, i.value, i.tags_json
        FROM quote_items i
        INNER JOIN quote_groups g ON g.id = i.group_id AND g.deleted_at IS NULL
        WHERE i.deleted_at IS NULL AND i.id > ?
        ORDER BY i.id ASC
        LIMIT ${AUTO_TAG_SCAN_BATCH_SIZE}
      `,
    },
  ]

  for (const target of targets) {
    // 规则模式在扫描前归一一次，避免「每条内容 × 每条规则」重复 trim/toLowerCase。
    const targetRules = rules
      .filter((rule) => rule.sourceType === 'all' || rule.sourceType === target.targetType)
      .map((rule) => ({ ...rule, normalizedPattern: `${rule.pattern ?? ''}`.trim().toLowerCase() }))
    if (!targetRules.length) continue
    // 中文注释：按主键游标分批扫描，避免一次把整库内容读进内存；写入仍在外层事务里，回滚语义不变。
    let lastId = 0
    for (;;) {
      const [rows] = await conn.query(target.sql, [lastId])
      if (!rows.length) break
      const assignments = []
      for (const row of rows) {
        lastId = Number(row.id)
        const currentTags = normalizeTags(parseJsonStringArray(row.tags_json), row.title, row.value)
        // 整条内容只小写、trim 一次，供本行全部规则复用。
        const matchText = `${row.title ?? ''}\n${row.value ?? ''}`.toLowerCase()
        const trimmedMatchText = matchText.trim()
        const tagsToAdd = []
        for (const rule of targetRules) {
          if (autoTagRuleMatches(rule, matchText, trimmedMatchText, currentTags)) tagsToAdd.push(...rule.targetTags)
        }
        if (!tagsToAdd.length) continue
        const nextTags = normalizeTags([...currentTags, ...tagsToAdd])
        if (sameTags(currentTags, nextTags)) continue
        assignments.push({
          targetType: target.targetType,
          itemId: Number(row.id),
          revision: Math.max(1, Number(row.revision) || 1),
          tags: nextTags,
          addedTagCount: nextTags.length - currentTags.length,
        })
      }
      if (assignments.length) {
        const updatedAssignments = await updateTaggedItemsBatch(conn, assignments)
        await syncItemTagsBatch(conn, updatedAssignments)
        changedItemCount += updatedAssignments.length
        addedTagCount += updatedAssignments.reduce((total, item) => total + item.addedTagCount, 0)
      }
      if (rows.length < AUTO_TAG_SCAN_BATCH_SIZE) break
    }
  }

  return { changedItemCount, addedTagCount, ruleCount: rules.length }
}

async function rewriteAutoTagRuleTargets(conn, normalizeTags, transformTags) {
  const [rows] = await conn.query('SELECT id, target_tags_json FROM auto_tag_rules')
  const updates = []
  for (const row of rows) {
    const currentTags = normalizeTags(parseJsonStringArray(row.target_tags_json))
    const nextTags = normalizeTags(transformTags(currentTags))
    if (sameTags(currentTags, nextTags)) continue
    updates.push({ id: Number(row.id), value: JSON.stringify(nextTags) })
  }
  for (let start = 0; start < updates.length; start += 200) {
    const batch = updates.slice(start, start + 200)
    await conn.execute(
      `UPDATE auto_tag_rules SET target_tags_json = CASE id
         ${batch.map(() => 'WHEN ? THEN ?').join(' ')} ELSE target_tags_json END
       WHERE id IN (${batch.map(() => '?').join(',')})`,
      [...batch.flatMap((update) => [update.id, update.value]), ...batch.map((update) => update.id)],
    )
  }
  return updates.length
}

function tagCenterRow(row) {
  const materialCount = Number(row.material_count ?? 0)
  const quoteCount = Number(row.quote_count ?? 0)
  return {
    id: Number(row.id),
    name: row.name,
    color: row.color ?? null,
    groupName: row.group_name ?? null,
    materialCount,
    quoteCount,
    materialGroupCount: Number(row.material_group_count ?? 0),
    quoteGroupCount: Number(row.quote_group_count ?? 0),
    totalCount: materialCount + quoteCount,
  }
}

function autoTagRuleRow(row) {
  return {
    id: Number(row.id),
    name: row.name,
    sourceType: row.source_type || 'all',
    matchMode: row.match_mode || 'contains',
    pattern: row.pattern ?? '',
    targetTags: parseJsonStringArray(row.target_tags_json),
    enabled: Number(row.enabled ?? 0) !== 0,
    priority: Number(row.priority ?? 100),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

// 中文注释：matchText / trimmedMatchText 由调用方按行预先算好，rule.normalizedPattern 由调用方按规则
// 预先归一，都不在这里重复计算——否则成本会是「内容条数 × 规则条数」倍。
//
// starts_with 与 ends_with 必须比对 trimmedMatchText。匹配文本是 `${title}\n${value}` 拼出来的：
// 标题为空时字符串以换行符开头，startsWith 永远不成立；正文尾部带空白时 endsWith 同样失效。
// 语录查询的 title 恒为 NULL，因此这两种模式此前对语录完全无效。equals 一直是按 trim 后比对的，
// 三种边界敏感模式现在口径一致。
function autoTagRuleMatches(rule, matchText, trimmedMatchText, currentTags) {
  if (rule.matchMode === 'tagless') return currentTags.length === 0
  const pattern = rule.normalizedPattern
  if (!pattern) return false
  if (rule.matchMode === 'starts_with') return trimmedMatchText.startsWith(pattern)
  if (rule.matchMode === 'ends_with') return trimmedMatchText.endsWith(pattern)
  if (rule.matchMode === 'equals') return trimmedMatchText === pattern
  return matchText.includes(pattern)
}

function normalizeTagCenterQuery(payload) {
  const source = ['all', 'material', 'quote', 'mixed', 'unused'].includes(payload.source)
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

function normalizeTagColor(value) {
  const text = `${value ?? ''}`.trim()
  if (!text) return null
  const normalized = text.startsWith('#') ? text : `#${text}`
  if (!TAG_COLOR_PATTERN.test(normalized)) throw new Error('标签颜色格式不正确')
  return normalized.toLowerCase()
}

function normalizeTagGroup(value) {
  const groupName = `${value ?? ''}`.trim()
  if (!groupName) return null
  if (groupName.length > 64) throw new Error('标签分组不能超过 64 个字符')
  return groupName
}

function normalizeAutoTagRulePayload(payload, normalizeTags) {
  const id = payload.id === undefined || payload.id === null || payload.id === ''
    ? null
    : normalizePositiveId(payload.id, '自动打标签规则')
  const name = `${payload.name ?? ''}`.trim()
  if (!name || name.length > 120) throw new Error('规则名称不能为空且不能超过 120 个字符')
  const sourceType = normalizeAutoTagSource(payload.sourceType ?? payload.source_type)
  const matchMode = normalizeAutoTagMatchMode(payload.matchMode ?? payload.match_mode)
  const pattern = normalizeAutoTagPattern(payload.pattern, matchMode)
  const targetTags = normalizeAutoTagTargets(payload.targetTags ?? payload.target_tags, normalizeTags)
  const priority = Math.max(0, Math.min(10000, Math.trunc(Number(payload.priority ?? 100))))
  return {
    id,
    name,
    sourceType,
    matchMode,
    pattern,
    targetTags,
    enabled: payload.enabled !== false && Number(payload.enabled ?? 1) !== 0,
    priority: Number.isFinite(priority) ? priority : 100,
  }
}

function normalizeAutoTagSource(value) {
  const sourceType = `${value ?? 'all'}`.trim()
  return AUTO_TAG_SOURCE_TYPES.has(sourceType) ? sourceType : 'all'
}

function normalizeAutoTagMatchMode(value) {
  const matchMode = `${value ?? 'contains'}`.trim()
  return AUTO_TAG_MATCH_MODES.has(matchMode) ? matchMode : 'contains'
}

function normalizeAutoTagPattern(value, matchMode) {
  const pattern = `${value ?? ''}`.trim()
  if (matchMode !== 'tagless' && !pattern) throw new Error('匹配内容不能为空')
  if (pattern.length > 240) throw new Error('匹配内容不能超过 240 个字符')
  return matchMode === 'tagless' ? '' : pattern
}

function normalizeAutoTagTargets(value, normalizeTags) {
  const rawValues = Array.isArray(value)
    ? value
    : `${value ?? ''}`.split(/[\s,，;；]+/)
  const tags = normalizeTags(rawValues.map((tag) => `${tag}`.trim().replace(/^#+/, '')).filter(Boolean))
  if (!tags.length) throw new Error('目标标签不能为空')
  return tags
}

function normalizePositiveId(value, label) {
  const id = Number(value)
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error(`${label}编号不正确`)
  return id
}

function sameTags(left, right) {
  return left.length === right.length && left.every((tag, index) => tag === right[index])
}

async function tagExists(conn, name) {
  const [rows] = await conn.execute('SELECT id FROM tags WHERE name = ? LIMIT 1', [name])
  return Boolean(rows.length)
}

async function autoTagRuleExists(conn, id) {
  const [rows] = await conn.execute('SELECT id FROM auto_tag_rules WHERE id = ? LIMIT 1', [id])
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
    `SELECT all_it.target_type, all_it.item_id, all_t.name,
       MAX(COALESCE(mi.revision, qi.revision)) AS revision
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
      revision: Math.max(1, Number(row.revision) || 1),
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
