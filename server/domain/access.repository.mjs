export function createAccessRepository(ctx) {
  const {
    DEFAULT_SETTINGS,
    appData,
    assertAccessNotLocked,
    clearAccessFailures,
    ensureDatabase,
    errorMessage,
    historyLikePattern,
    issueAccessToken,
    mergeStoredPassword,
    normalizeDesiredRetention,
    normalizeGroupDisplayConfig,
    groupExists,
    parseJsonObject,
    recordAccessFailure,
    requestAccessToken,
    saveSettingsToDb,
    testMysqlConnection,
    verifyAccessPassword,
    verifyAccessToken,
    withConfiguredConn,
    writeDbConfig,
  } = ctx

  const accessCommands = {
    // 中文注释：是什么：access_status 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 access_status 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async access_status(_payload, req) {
      return {
        required: Boolean(ctx.accessConfig?.required),
        authenticated: verifyAccessToken(requestAccessToken(req)),
      }
    },

    // 中文注释：是什么：verify_access 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 verify_access 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async verify_access(payload, req) {
      assertAccessNotLocked(req)
      if (!ctx.accessConfig?.required) {
        return { token: issueAccessToken(), message: '无需访问密码' }
      }
      if (!verifyAccessPassword(payload.password)) {
        recordAccessFailure(req)
        const error = new Error('访问密码不正确')
        error.statusCode = 401
        throw error
      }
      clearAccessFailures(req)
      return {
        token: issueAccessToken(),
        message: '验证成功',
      }
    },
  }

  const appCommands = {
    // 中文注释：是什么：load_app_data 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_app_data 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async load_app_data(payload) {
      return appData(payload.groupId ?? null, {
        materialQuery: payload.materialQuery,
        historyQuery: payload.historyQuery,
      })
    },

    async global_search(payload) {
      const query = `${payload.query ?? ''}`.trim().toLowerCase().slice(0, 120)
      const limit = Math.min(12, Math.max(3, Math.floor(Number(payload.limit) || 8)))
      if (!query) return emptyGlobalSearch(query)
      return withConfiguredConn((conn) => loadGlobalSearchResults(conn, query, limit, historyLikePattern(query)))
    },

    async load_config_templates() {
      return withConfiguredConn((conn) => loadConfigTemplates(conn, parseJsonObject))
    },

    async save_config_template(payload) {
      const templateType = normalizeConfigTemplateType(payload.templateType ?? payload.template_type)
      const name = normalizeConfigTemplateName(payload.name)
      const description = normalizeConfigTemplateDescription(payload.description)
      const config = normalizeConfigTemplateConfig(templateType, payload.config, normalizeGroupDisplayConfig)
      const sourceGroupId = normalizeConfigTemplateGroupId(payload.sourceGroupId ?? payload.source_group_id)
      return withConfiguredConn(async (conn) => {
        if (sourceGroupId !== null && !(await groupExists(conn, sourceGroupId))) throw new Error('来源素材库不存在')
        await conn.execute(
          `INSERT INTO config_templates
             (template_type, name, description, config_json, source_group_id)
           VALUES (?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             description = VALUES(description),
             config_json = VALUES(config_json),
             source_group_id = VALUES(source_group_id)`,
          [templateType, name, description, JSON.stringify(config), sourceGroupId],
        )
        return configTemplateMutation(conn, parseJsonObject, '模板已保存')
      })
    },

    async copy_config_template(payload) {
      const id = Number(payload.id)
      if (!Number.isFinite(id) || id <= 0) throw new Error('模板不存在')
      return withConfiguredConn(async (conn) => {
        const [rows] = await conn.execute('SELECT * FROM config_templates WHERE id = ? LIMIT 1', [id])
        const source = rows[0]
        if (!source) throw new Error('模板不存在')
        const name = await nextConfigTemplateCopyName(conn, source.template_type, source.name)
        await conn.execute(
          `INSERT INTO config_templates
             (template_type, name, description, config_json, source_group_id)
           VALUES (?, ?, ?, ?, ?)`,
          [source.template_type, name, source.description ?? null, source.config_json, source.source_group_id ?? null],
        )
        return configTemplateMutation(conn, parseJsonObject, '模板已复制')
      })
    },

    async delete_config_template(payload) {
      const id = Number(payload.id)
      if (!Number.isFinite(id) || id <= 0) throw new Error('模板不存在')
      return withConfiguredConn(async (conn) => {
        const [result] = await conn.execute('DELETE FROM config_templates WHERE id = ?', [id])
        if (!result.affectedRows) throw new Error('模板不存在')
        return configTemplateMutation(conn, parseJsonObject, '模板已删除')
      })
    },

    async apply_config_template(payload) {
      const id = Number(payload.id)
      const targetGroupId = normalizeConfigTemplateGroupId(payload.targetGroupId ?? payload.target_group_id)
      const fallbackGroupId = normalizeConfigTemplateGroupId(payload.groupId ?? payload.group_id)
      if (!Number.isFinite(id) || id <= 0) throw new Error('模板不存在')
      return withConfiguredConn(async (conn) => {
        const [rows] = await conn.execute('SELECT * FROM config_templates WHERE id = ? LIMIT 1', [id])
        const row = rows[0]
        if (!row) throw new Error('模板不存在')
        if (row.template_type === 'display') {
          if (targetGroupId === null) throw new Error('请选择要应用的素材库')
          if (!(await groupExists(conn, targetGroupId))) throw new Error('目标素材库不存在')
          const config = normalizeConfigTemplateConfig('display', parseJsonObject(row.config_json), normalizeGroupDisplayConfig)
          await conn.execute(
            'UPDATE material_groups SET display_config_json = ? WHERE id = ?',
            [JSON.stringify(config), targetGroupId],
          )
          return {
            message: '展示模板已应用',
            data: await appData(targetGroupId),
          }
        }
        return {
          message: row.template_type === 'random' ? '随机模板已准备应用' : '导入模板已准备应用',
          data: await appData(targetGroupId ?? fallbackGroupId),
        }
      })
    },
  }

  const appConfigCommands = {
    // 中文注释：是什么：initialize_database 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 initialize_database 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async initialize_database(payload) {
      const config = await mergeStoredPassword(payload.config)
      await ensureDatabase(config)
      await writeDbConfig(config)
      return appData(null)
    },

    // 中文注释：是什么：test_connection 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 test_connection 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async test_connection(payload) {
      try {
        return { ok: true, message: await testMysqlConnection(await mergeStoredPassword(payload.config)) }
      } catch (error) {
        return { ok: false, message: errorMessage(error) }
      }
    },

    // 中文注释：是什么：save_app_settings 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 save_app_settings 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async save_app_settings(payload) {
      const settings = { ...DEFAULT_SETTINGS, ...payload.settings }
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        await saveSettingsToDb(conn, settings)
        await conn.execute('UPDATE memory_plans SET desired_retention = ? WHERE enabled = 1', [
          normalizeDesiredRetention(settings.memoryDesiredRetention),
        ])
        return appData(settings.defaultGroupId)
      })
    },
  }

  return {
    ...accessCommands,
    ...appCommands,
    ...appConfigCommands,
  }
}

function emptyGlobalSearch(query) {
  return {
    query,
    total: 0,
    groups: globalSearchGroups({
      material: [],
      quote: [],
      history: [],
      import: [],
      tag: [],
    }),
  }
}

async function loadGlobalSearchResults(conn, query, limit, keyword) {
  const [materialRows] = await conn.query(
    `SELECT
       mi.id,
       mi.group_id,
       COALESCE(mi.title, '') AS title,
       mi.value,
       mi.item_type,
       mg.name AS group_name,
       DATE_FORMAT(mi.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
       DATE_FORMAT(mi.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
     FROM material_items mi
     INNER JOIN material_groups mg ON mg.id = mi.group_id
     WHERE mi.deleted_at IS NULL
       AND mg.deleted_at IS NULL
       AND (
         LOWER(COALESCE(mi.title, '')) LIKE ? ESCAPE '\\\\'
         OR LOWER(mi.value) LIKE ? ESCAPE '\\\\'
         OR LOWER(COALESCE(mi.tags_json, '')) LIKE ? ESCAPE '\\\\'
         OR LOWER(COALESCE(mi.note, '')) LIKE ? ESCAPE '\\\\'
         OR LOWER(mg.name) LIKE ? ESCAPE '\\\\'
       )
     ORDER BY mi.updated_at DESC, mi.id DESC
     LIMIT ${limit}`,
    [keyword, keyword, keyword, keyword, keyword],
  )
  const [quoteRows] = await conn.query(
    `SELECT
       qi.id,
       qi.group_id,
       qi.value,
       qg.name AS group_name,
       DATE_FORMAT(qi.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
       DATE_FORMAT(qi.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
     FROM quote_items qi
     INNER JOIN quote_groups qg ON qg.id = qi.group_id
     WHERE qi.deleted_at IS NULL
       AND qg.deleted_at IS NULL
       AND (
         LOWER(qi.value) LIKE ? ESCAPE '\\\\'
         OR LOWER(COALESCE(qi.tags_json, '')) LIKE ? ESCAPE '\\\\'
         OR LOWER(qg.name) LIKE ? ESCAPE '\\\\'
       )
     ORDER BY qi.updated_at DESC, qi.id DESC
     LIMIT ${limit}`,
    [keyword, keyword, keyword],
  )
  const [historyRows] = await conn.query(
    `SELECT
       h.id,
       h.group_id,
       COALESCE(h.result_name, '') AS result_name,
       COALESCE(h.source_label, g.name, '历史记录') AS source_label,
       h.result,
       DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
     FROM generation_history h
     LEFT JOIN material_groups g ON g.id = h.group_id
     WHERE h.deleted_at IS NULL
       AND (
         LOWER(COALESCE(h.result_name, '')) LIKE ? ESCAPE '\\\\'
         OR LOWER(COALESCE(h.source_label, g.name, '')) LIKE ? ESCAPE '\\\\'
         OR LOWER(h.result) LIKE ? ESCAPE '\\\\'
         OR LOWER(COALESCE(h.rule_snapshot, '')) LIKE ? ESCAPE '\\\\'
       )
     ORDER BY h.created_at DESC, h.id DESC
     LIMIT ${limit}`,
    [keyword, keyword, keyword, keyword],
  )
  const [importRows] = await conn.query(
    `SELECT
       s.id,
       s.target_group_id,
       s.session_key,
       s.status,
       COALESCE(s.source_file_name, '') AS source_file_name,
       COALESCE(g.name, '') AS group_name,
       DATE_FORMAT(s.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
       DATE_FORMAT(s.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
     FROM import_sessions s
     LEFT JOIN material_groups g ON g.id = s.target_group_id
     WHERE s.deleted_at IS NULL
       AND (
         CAST(s.id AS CHAR) LIKE ? ESCAPE '\\\\'
         OR LOWER(s.session_key) LIKE ? ESCAPE '\\\\'
         OR LOWER(s.status) LIKE ? ESCAPE '\\\\'
         OR LOWER(COALESCE(s.source_file_name, '')) LIKE ? ESCAPE '\\\\'
         OR LOWER(COALESCE(s.source_file_hash, '')) LIKE ? ESCAPE '\\\\'
         OR LOWER(COALESCE(g.name, '')) LIKE ? ESCAPE '\\\\'
         OR EXISTS (
           SELECT 1 FROM import_items ii
           WHERE ii.session_id = s.id
             AND (
               LOWER(ii.client_item_id) LIKE ? ESCAPE '\\\\'
               OR LOWER(ii.status) LIKE ? ESCAPE '\\\\'
               OR LOWER(COALESCE(ii.title, '')) LIKE ? ESCAPE '\\\\'
               OR LOWER(COALESCE(ii.text_content, ii.text_preview, '')) LIKE ? ESCAPE '\\\\'
               OR LOWER(COALESCE(ii.source_meta_json, '')) LIKE ? ESCAPE '\\\\'
             )
         )
       )
     ORDER BY s.updated_at DESC, s.id DESC
     LIMIT ${limit}`,
    [keyword, keyword, keyword, keyword, keyword, keyword, keyword, keyword, keyword, keyword, keyword],
  )
  const [tagRows] = await conn.query(
    `SELECT
       t.id,
       t.name,
       t.group_name,
       t.color,
       COUNT(it.item_id) AS total_count,
       DATE_FORMAT(t.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
     FROM tags t
     LEFT JOIN item_tags it ON it.tag_id = t.id
     WHERE LOWER(t.name) LIKE ? ESCAPE '\\\\'
        OR LOWER(COALESCE(t.group_name, '')) LIKE ? ESCAPE '\\\\'
     GROUP BY t.id, t.name, t.group_name, t.color, t.updated_at
     ORDER BY total_count DESC, t.name ASC
     LIMIT ${limit}`,
    [keyword, keyword],
  )

  const groups = globalSearchGroups({
    material: materialRows.map((row) => globalSearchItem({
      kind: 'material',
      id: row.id,
      groupId: row.group_id,
      title: row.title || previewText(row.value, 48) || '未命名素材',
      subtitle: `${row.group_name ?? '素材库'} · ${row.item_type ?? '素材'}`,
      snippet: previewText(row.value, 140),
      sourceLabel: row.group_name ?? '素材库',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
    quote: quoteRows.map((row) => globalSearchItem({
      kind: 'quote',
      id: row.id,
      groupId: row.group_id,
      title: previewText(row.value, 64) || '语录',
      subtitle: row.group_name ?? '语录库',
      snippet: previewText(row.value, 140),
      sourceLabel: row.group_name ?? '语录库',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
    history: historyRows.map((row) => globalSearchItem({
      kind: 'history',
      id: row.id,
      groupId: row.group_id,
      title: row.result_name || row.source_label || '生成历史',
      subtitle: row.source_label ?? '历史',
      snippet: previewText(row.result, 140),
      sourceLabel: row.source_label ?? '历史',
      createdAt: row.created_at,
      updatedAt: row.created_at,
    })),
    import: importRows.map((row) => globalSearchItem({
      kind: 'import',
      id: row.id,
      groupId: row.target_group_id,
      title: row.source_file_name || row.session_key || `导入任务 #${row.id}`,
      subtitle: `${row.status ?? '任务'}${row.group_name ? ` · ${row.group_name}` : ''}`,
      snippet: row.session_key,
      sourceLabel: row.group_name || '导入任务',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
    tag: tagRows.map((row) => globalSearchItem({
      kind: 'tag',
      id: row.id,
      groupId: null,
      title: `#${row.name}`,
      subtitle: row.group_name || '标签',
      snippet: `引用 ${Number(row.total_count ?? 0)} 次`,
      sourceLabel: row.group_name || '标签中心',
      createdAt: null,
      updatedAt: row.updated_at,
    })),
  })

  return {
    query,
    total: groups.reduce((sum, group) => sum + group.count, 0),
    groups,
  }
}

function globalSearchGroups(resultsByKind) {
  return [
    { kind: 'material', label: '素材', items: resultsByKind.material },
    { kind: 'quote', label: '语录', items: resultsByKind.quote },
    { kind: 'history', label: '历史', items: resultsByKind.history },
    { kind: 'import', label: '导入任务', items: resultsByKind.import },
    { kind: 'tag', label: '标签', items: resultsByKind.tag },
  ].map((group) => ({
    ...group,
    count: group.items.length,
  }))
}

function globalSearchItem({ kind, id, groupId, title, subtitle, snippet, sourceLabel, createdAt, updatedAt }) {
  return {
    id: `${kind}:${Number(id)}`,
    kind,
    title: `${title ?? ''}`.trim(),
    subtitle: `${subtitle ?? ''}`.trim(),
    snippet: `${snippet ?? ''}`.trim(),
    sourceLabel: `${sourceLabel ?? ''}`.trim(),
    targetId: Number(id),
    groupId: groupId === null || groupId === undefined ? null : Number(groupId),
    createdAt: createdAt ?? null,
    updatedAt: updatedAt ?? null,
  }
}

function previewText(value, maxLength) {
  const text = `${value ?? ''}`.replace(/\s+/g, ' ').trim()
  if (text.length <= maxLength) return text
  return `${text.slice(0, Math.max(1, maxLength - 1))}…`
}

const CONFIG_TEMPLATE_TYPES = new Set(['random', 'display', 'import'])

function normalizeConfigTemplateType(value) {
  const type = `${value ?? ''}`.trim()
  if (!CONFIG_TEMPLATE_TYPES.has(type)) throw new Error('模板类型不支持')
  return type
}

function normalizeConfigTemplateName(value) {
  const name = `${value ?? ''}`.trim().replace(/\s+/g, ' ').slice(0, 120)
  if (!name) throw new Error('模板名称不能为空')
  return name
}

function normalizeConfigTemplateDescription(value) {
  const description = `${value ?? ''}`.trim().slice(0, 500)
  return description || null
}

function normalizeConfigTemplateGroupId(value) {
  if (value === null || value === undefined || value === '') return null
  const id = Number(value)
  if (!Number.isFinite(id) || id <= 0) return null
  return Math.floor(id)
}

function normalizeConfigTemplateConfig(templateType, value, normalizeGroupDisplayConfig) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  if (templateType === 'display') return normalizeGroupDisplayConfig(source)
  return JSON.parse(JSON.stringify(source))
}

async function loadConfigTemplates(conn, parseJsonObject) {
  const [rows] = await conn.query(`
    SELECT
      id,
      template_type,
      name,
      description,
      config_json,
      source_group_id,
      DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM config_templates
    ORDER BY FIELD(template_type, 'random', 'display', 'import'), updated_at DESC, id DESC
  `)
  return rows.map((row) => configTemplateFromRow(row, parseJsonObject))
}

function configTemplateFromRow(row, parseJsonObject) {
  return {
    id: Number(row.id),
    templateType: normalizeConfigTemplateType(row.template_type),
    name: `${row.name ?? ''}`,
    description: row.description ?? null,
    config: parseJsonObject(row.config_json) ?? {},
    sourceGroupId: row.source_group_id === null || row.source_group_id === undefined
      ? null
      : Number(row.source_group_id),
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  }
}

async function configTemplateMutation(conn, parseJsonObject, message) {
  return {
    message,
    templates: await loadConfigTemplates(conn, parseJsonObject),
  }
}

async function nextConfigTemplateCopyName(conn, templateType, sourceName) {
  const baseName = `${sourceName ?? '配置模板'}`.replace(/\s+副本(?:\s+\d+)?$/, '').slice(0, 100) || '配置模板'
  for (let index = 1; index <= 100; index += 1) {
    const name = index === 1 ? `${baseName} 副本` : `${baseName} 副本 ${index}`
    const [rows] = await conn.execute(
      'SELECT id FROM config_templates WHERE template_type = ? AND name = ? LIMIT 1',
      [templateType, name],
    )
    if (!rows.length) return name
  }
  return `${baseName} 副本 ${Date.now()}`
}
