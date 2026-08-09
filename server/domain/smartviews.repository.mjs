import {
  countSmartViewItems,
  countSmartViews,
  loadSmartViewItems,
  loadSmartViewRow,
  mapSmartView,
  normalizeSmartViewRule,
  previewSmartView,
} from '../runtime/smart-views.mjs'

function duplicateSmartViewNameError(error) {
  return error?.code === 'ER_DUP_ENTRY' ? new Error('智能集合名称已存在') : error
}

export function createSmartViewsRepository(ctx) {
  const { withConfiguredConn } = ctx
  return {
    async list_smart_views() {
      return withConfiguredConn(async (conn) => {
        const [rows] = await conn.query(
          `SELECT id, name, description, rule_json,
             DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
             DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
           FROM smart_views
           ORDER BY updated_at DESC, id DESC`,
        )
        const views = rows.map((row) => mapSmartView(row))
        const counts = await countSmartViews(conn, views)
        return views.map((view) => ({ ...view, itemCount: counts.get(view.id) ?? 0 }))
      })
    },

    async preview_smart_view(payload) {
      return withConfiguredConn(async (conn) => {
        let rule = payload.rule
        if (!rule) {
          const row = await loadSmartViewRow(conn, payload.id)
          if (!row) throw new Error('智能集合不存在')
          rule = mapSmartView(row).rule
        }
        return previewSmartView(conn, normalizeSmartViewRule(rule), payload.limit)
      })
    },

    async load_smart_view_items(payload) {
      return withConfiguredConn(async (conn) => {
        const row = await loadSmartViewRow(conn, payload.id)
        if (!row) throw new Error('智能集合不存在')
        return loadSmartViewItems(conn, mapSmartView(row).rule, { limit: payload.limit })
      })
    },

    async save_smart_view(payload) {
      return withConfiguredConn(async (conn) => {
        const rule = normalizeSmartViewRule(payload.rule)
        try {
          if (payload.id) {
            const [result] = await conn.execute(
              `UPDATE smart_views
               SET name = ?, description = ?, rule_json = ?, updated_at = CURRENT_TIMESTAMP
               WHERE id = ?`,
              [payload.name, payload.description || null, JSON.stringify(rule), payload.id],
            )
            if (!Number(result.affectedRows ?? 0)) throw new Error('智能集合不存在')
          } else {
            const [result] = await conn.execute(
              'INSERT INTO smart_views (name, description, rule_json) VALUES (?, ?, ?)',
              [payload.name, payload.description || null, JSON.stringify(rule)],
            )
            payload.id = Number(result.insertId)
          }
        } catch (error) {
          throw duplicateSmartViewNameError(error)
        }
        const row = await loadSmartViewRow(conn, payload.id)
        return mapSmartView(row, await countSmartViewItems(conn, rule))
      })
    },

    async delete_smart_view(payload) {
      return withConfiguredConn(async (conn) => {
        const [result] = await conn.execute('DELETE FROM smart_views WHERE id = ?', [payload.id])
        const deletedCount = Number(result.affectedRows ?? 0)
        if (!deletedCount) throw new Error('智能集合不存在')
        return { deletedCount, message: '智能集合已删除' }
      })
    },
  }
}
