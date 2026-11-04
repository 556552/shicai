import { parseJsonObject, parseJsonStringArray } from '../utils/json.mjs'
import { normalizedBackupDateTime } from '../utils/validation.mjs'
import { chunk, SQL_BATCH_SIZE } from '../utils/sql-batch.mjs'
import { backupGenerationSourceScope, restoreGenerationSourceScope } from './generation-source-backup.mjs'

// 模板只转换已知的数据库引用字段，保留其他配置，兼容后续扩展和自定义模板。
function mapTemplateConfig(config, mapGroup, mapScope) {
  const mapped = { ...config }
  for (const key of ['groupId', 'selectedTargetGroupId']) {
    if (key in mapped) mapped[key] = mapGroup(mapped[key])
  }
  if (Array.isArray(mapped.activeMixedGroupIds)) mapped.activeMixedGroupIds = mapped.activeMixedGroupIds.map(mapGroup).filter(Boolean)
  for (const key of ['groupRatios', 'randomGroupQuotas']) {
    if (mapped[key] && typeof mapped[key] === 'object' && !Array.isArray(mapped[key])) {
      mapped[key] = Object.fromEntries(Object.entries(mapped[key]).flatMap(([id, value]) => {
        const mappedId = mapGroup(id)
        return mappedId ? [[mappedId, value]] : []
      }))
    }
  }
  for (const key of ['sourceScope', 'generationSourceScope']) {
    if (key in mapped) mapped[key] = mapScope(mapped[key])
  }
  if (mapped.random && typeof mapped.random === 'object' && !Array.isArray(mapped.random)) {
    mapped.random = mapTemplateConfig(mapped.random, mapGroup, mapScope)
  }
  return mapped
}

export async function loadBackupUserConfig(conn, { categoryBackupIdById, groupBackupIdById, itemIdToBackupId }, smartViews) {
  const [templates] = await conn.query('SELECT template_type, name, description, config_json, source_group_id, created_at, updated_at FROM config_templates ORDER BY id')
  const [rules] = await conn.query('SELECT name, source_type, match_mode, pattern, target_tags_json, enabled, priority, created_at, updated_at FROM auto_tag_rules ORDER BY id')
  const [tags] = await conn.query('SELECT name, color, group_name, created_at, updated_at FROM tags ORDER BY id')
  const views = new Map(smartViews.map((view) => [Number(view.id), `smart-view-${view.id}`]))
  const mapGroup = (id) => groupBackupIdById.get(Number(id)) ?? null
  const mapScope = (scope) => backupGenerationSourceScope(scope, categoryBackupIdById, groupBackupIdById, views, itemIdToBackupId)
  const dates = (row) => ({ createdAt: row.created_at, updatedAt: row.updated_at })
  return {
    configTemplates: templates.map((row) => ({
      templateType: row.template_type, name: row.name, description: row.description,
      config: mapTemplateConfig(parseJsonObject(row.config_json) ?? {}, mapGroup, mapScope),
      sourceGroupBackupId: mapGroup(row.source_group_id), ...dates(row),
    })),
    autoTagRules: rules.map((row) => ({
      name: row.name, sourceType: row.source_type, matchMode: row.match_mode, pattern: row.pattern,
      targetTags: parseJsonStringArray(row.target_tags_json), enabled: Number(row.enabled) !== 0,
      priority: Number(row.priority), ...dates(row),
    })),
    tags: tags.map((row) => ({ name: row.name, color: row.color, groupName: row.group_name, ...dates(row) })),
  }
}

export async function restoreBackupUserConfig(conn, backup, { categoryKeyToId, groupNameToId, smartViewKeyToId, itemKeyToId }) {
  const fallback = new Date().toISOString().slice(0, 19).replace('T', ' ')
  const dates = (row) => [normalizedBackupDateTime(row.createdAt) ?? fallback, normalizedBackupDateTime(row.updatedAt) ?? fallback]
  const mapGroup = (key) => groupNameToId.get(`${key}`) ?? groupNameToId.get(`group-${key}`) ?? null
  const mapScope = (scope) => restoreGenerationSourceScope(scope, categoryKeyToId, groupNameToId, smartViewKeyToId, itemKeyToId)
  const definitions = [
    {
      table: 'config_templates',
      fields: 'template_type, name, description, config_json, source_group_id, created_at, updated_at',
      rows: (backup.configTemplates ?? []).map((row) => {
        if (!row || !['scene', 'random', 'display', 'import', 'learning'].includes(row.templateType)
          || !row.name || !row.config || typeof row.config !== 'object' || Array.isArray(row.config)) throw new Error('备份配置模板格式不正确')
        return [row.templateType, row.name, row.description ?? null,
          JSON.stringify(mapTemplateConfig(row.config, mapGroup, mapScope)), mapGroup(row.sourceGroupBackupId), ...dates(row)]
      }),
    },
    {
      table: 'auto_tag_rules',
      fields: 'name, source_type, match_mode, pattern, target_tags_json, enabled, priority, created_at, updated_at',
      rows: (backup.autoTagRules ?? []).map((row) => {
        if (!row?.name || !Array.isArray(row.targetTags)) throw new Error('备份自动标签规则格式不正确')
        return [row.name, row.sourceType ?? 'all', row.matchMode ?? 'contains', row.pattern ?? null,
          JSON.stringify(row.targetTags), row.enabled === false ? 0 : 1, row.priority ?? 100, ...dates(row)]
      }),
    },
    {
      table: 'tags', fields: 'name, color, group_name, created_at, updated_at',
      rows: (backup.tags ?? []).map((row) => {
        if (!row?.name) throw new Error('备份标签格式不正确')
        return [row.name, row.color ?? null, row.groupName ?? null, ...dates(row)]
      }),
    },
  ]
  for (const { table, fields, rows } of definitions) {
    for (const batch of chunk(rows, SQL_BATCH_SIZE)) {
      await conn.query(`INSERT INTO ${table} (${fields}) VALUES ?`, [batch])
    }
  }
}