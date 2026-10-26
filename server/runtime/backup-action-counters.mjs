import { parseJsonArray } from '../utils/json.mjs'

function backupRow(row) {
  return {
    scopeType: row.scope_type,
    scopeKey: row.scope_key,
    name: row.name ?? '',
    note: row.note ?? '',
    actionWords: parseJsonArray(row.action_words_json),
    effectPreset: row.effect_preset,
    animationEnabled: Number(row.animation_enabled) !== 0,
    hapticEnabled: Number(row.haptic_enabled) !== 0,
    clickCount: Math.max(0, Number(row.click_count) || 0),
    lastClickedAtMs: row.last_clicked_at_ms === null ? null : Number(row.last_clicked_at_ms),
    configRevision: Math.max(0, Number(row.config_revision) || 0),
    counterEpoch: Math.max(1, Number(row.counter_epoch) || 1),
    createdAtMs: Number(row.created_at_ms),
    updatedAtMs: Number(row.updated_at_ms),
  }
}

export async function loadBackupActionCounters(conn) {
  const [rows] = await conn.query(
    `SELECT scope_type, scope_key, name, note, action_words_json, effect_preset, animation_enabled,
       haptic_enabled, click_count, last_clicked_at_ms, config_revision, counter_epoch,
       created_at_ms, updated_at_ms FROM action_counters ORDER BY scope_type, scope_key`,
  )
  return rows.map(backupRow)
}

export async function restoreBackupActionCounters(conn, backup) {
  const counters = Array.isArray(backup.actionCounters) ? backup.actionCounters : []
  await conn.query('DELETE FROM action_counters')
  for (const source of counters) {
    if (!source || typeof source !== 'object' || Array.isArray(source)) throw new Error('备份动作计数器格式不正确')
    const scopeType = `${source.scopeType ?? ''}`.trim().slice(0, 40)
    const scopeKey = `${source.scopeKey ?? ''}`.trim().slice(0, 120)
    if (!/^[a-z][a-z0-9_-]{0,39}$/.test(scopeType) || !scopeKey) throw new Error('备份动作计数器作用域不正确')
    const words = [...new Set((Array.isArray(source.actionWords) ? source.actionWords : [])
      .map((word) => `${word}`.trim().slice(0, 20)).filter(Boolean))].slice(0, 20)
    const now = Date.now()
    await conn.execute(
      `INSERT INTO action_counters
       (scope_type, scope_key, name, note, action_words_json, effect_preset, animation_enabled,
        haptic_enabled, click_count, last_clicked_at_ms, config_revision, counter_epoch,
        created_at_ms, updated_at_ms)
       VALUES (?, ?, ?, ?, ?, 'float', ?, ?, ?, ?, ?, ?, ?, ?)`,
      [scopeType, scopeKey, `${source.name ?? ''}`.trim().slice(0, 120), `${source.note ?? ''}`.slice(0, 2_000),
        JSON.stringify(words.length ? words : ['点击', '踩', '踩踏', '践踏']),
        source.animationEnabled === false ? 0 : 1, source.hapticEnabled ? 1 : 0,
        Math.max(0, Number(source.clickCount) || 0), source.lastClickedAtMs ?? null,
        Math.max(0, Number(source.configRevision) || 0), Math.max(1, Number(source.counterEpoch) || 1),
        Math.max(1, Number(source.createdAtMs) || now), now],
    )
  }
}
