import {
  mutationRequestAlreadyApplied,
  mutationRequestHash,
  normalizeClientRequestId,
} from '../runtime/idempotency.mjs'
import { revisionConflict } from '../runtime/revisions.mjs'
import { parseJsonArray } from '../utils/json.mjs'

const DEFAULT_ACTION_WORDS = Object.freeze(['点击', '踩', '踩踏', '践踏'])
const ACTION_COUNTER_SELECT = `
  scope_type, scope_key, name, note, action_words_json, effect_preset, animation_enabled,
  haptic_enabled, click_count, last_clicked_at_ms, config_revision, counter_epoch,
  created_at_ms, updated_at_ms`

function normalizedWords(value) {
  const words = parseJsonArray(value).map((word) => `${word}`.trim()).filter(Boolean).slice(0, 20)
  return words.length ? [...new Set(words)] : [...DEFAULT_ACTION_WORDS]
}

function defaultState(scopeType, scopeKey) {
  return {
    scopeType,
    scopeKey,
    name: '',
    note: '',
    actionWords: [...DEFAULT_ACTION_WORDS],
    effectPreset: 'float',
    animationEnabled: true,
    hapticEnabled: false,
    clickCount: 0,
    lastClickedAtMs: null,
    configRevision: 0,
    counterEpoch: 1,
    createdAtMs: null,
    updatedAtMs: null,
  }
}

function actionCounterState(row, scopeType, scopeKey) {
  if (!row) return defaultState(scopeType, scopeKey)
  return {
    scopeType: row.scope_type,
    scopeKey: row.scope_key,
    name: row.name ?? '',
    note: row.note ?? '',
    actionWords: normalizedWords(row.action_words_json),
    effectPreset: row.effect_preset === 'float' ? row.effect_preset : 'float',
    animationEnabled: Number(row.animation_enabled) !== 0,
    hapticEnabled: Number(row.haptic_enabled) !== 0,
    clickCount: Math.max(0, Number(row.click_count) || 0),
    lastClickedAtMs: row.last_clicked_at_ms === null ? null : Number(row.last_clicked_at_ms),
    configRevision: Math.max(0, Number(row.config_revision) || 0),
    counterEpoch: Math.max(1, Number(row.counter_epoch) || 1),
    createdAtMs: row.created_at_ms === null ? null : Number(row.created_at_ms),
    updatedAtMs: row.updated_at_ms === null ? null : Number(row.updated_at_ms),
  }
}

async function loadRow(conn, scopeType, scopeKey, forUpdate = false) {
  const [rows] = await conn.execute(
    `SELECT ${ACTION_COUNTER_SELECT} FROM action_counters
     WHERE scope_type = ? AND scope_key = ? LIMIT 1${forUpdate ? ' FOR UPDATE' : ''}`,
    [scopeType, scopeKey],
  )
  return rows[0] ?? null
}

async function loadState(conn, payload) {
  return actionCounterState(await loadRow(conn, payload.scopeType, payload.scopeKey), payload.scopeType, payload.scopeKey)
}

async function recordMutation(conn, commandName, payload) {
  const requestId = normalizeClientRequestId(payload.requestId)
  return mutationRequestAlreadyApplied(conn, {
    requestId,
    commandName,
    requestHash: mutationRequestHash({ ...payload, requestId: undefined }),
  })
}

async function mutate(ctx, commandName, payload, handler) {
  return ctx.withConfiguredConn(async (conn) => {
    await conn.beginTransaction()
    try {
      if (!(await recordMutation(conn, commandName, payload))) await handler(conn)
      await conn.commit()
      return loadState(conn, payload)
    } catch (error) {
      await conn.rollback()
      throw error
    }
  })
}

export function createActionCountersRepository(ctx) {
  const withReadConn = ctx.withConfiguredReadConn ?? ctx.withConfiguredConn
  return {
    async load_action_counter(payload) {
      return withReadConn((conn) => loadState(conn, payload))
    },

    async save_action_counter_config(payload) {
      return mutate(ctx, 'save_action_counter_config', payload, async (conn) => {
        const row = await loadRow(conn, payload.scopeType, payload.scopeKey, true)
        const currentRevision = Math.max(0, Number(row?.config_revision) || 0)
        if (currentRevision !== payload.expectedConfigRevision) throw revisionConflict('动作计数器配置', currentRevision)
        const now = Date.now()
        if (row) {
          await conn.execute(
            `UPDATE action_counters SET name = ?, note = ?, action_words_json = ?, effect_preset = ?,
             animation_enabled = ?, haptic_enabled = ?, config_revision = config_revision + 1,
             updated_at_ms = ? WHERE scope_type = ? AND scope_key = ?`,
            // 老客户端只传备注，不能因此抹掉由新版界面保存的独立名称。
            [payload.name ?? row.name ?? '', payload.note, JSON.stringify(payload.actionWords), payload.effectPreset,
              payload.animationEnabled ? 1 : 0, payload.hapticEnabled ? 1 : 0, now,
              payload.scopeType, payload.scopeKey],
          )
          return
        }
        await conn.execute(
          `INSERT INTO action_counters
           (scope_type, scope_key, name, note, action_words_json, effect_preset, animation_enabled,
            haptic_enabled, click_count, config_revision, counter_epoch, created_at_ms, updated_at_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1, 1, ?, ?)`,
          [payload.scopeType, payload.scopeKey, payload.name ?? '', payload.note, JSON.stringify(payload.actionWords),
            payload.effectPreset, payload.animationEnabled ? 1 : 0, payload.hapticEnabled ? 1 : 0, now, now],
        )
      })
    },

    async increment_action_counter(payload) {
      return mutate(ctx, 'increment_action_counter', payload, async (conn) => {
        const row = await loadRow(conn, payload.scopeType, payload.scopeKey, true)
        const currentEpoch = Math.max(1, Number(row?.counter_epoch) || 1)
        if (currentEpoch !== payload.expectedCounterEpoch) throw revisionConflict('动作计数器轮次', currentEpoch)
        const now = Date.now()
        if (row) {
          await conn.execute(
            `UPDATE action_counters SET click_count = click_count + ?, last_clicked_at_ms = ?, updated_at_ms = ?
             WHERE scope_type = ? AND scope_key = ?`,
            [payload.delta, now, now, payload.scopeType, payload.scopeKey],
          )
          return
        }
        await conn.execute(
          `INSERT INTO action_counters
           (scope_type, scope_key, note, action_words_json, effect_preset, animation_enabled,
            haptic_enabled, click_count, last_clicked_at_ms, config_revision, counter_epoch, created_at_ms, updated_at_ms)
           VALUES (?, ?, '', ?, 'float', 1, 0, ?, ?, 0, 1, ?, ?)
           ON DUPLICATE KEY UPDATE click_count = click_count + VALUES(click_count),
            last_clicked_at_ms = VALUES(last_clicked_at_ms), updated_at_ms = VALUES(updated_at_ms)`,
          [payload.scopeType, payload.scopeKey, JSON.stringify(DEFAULT_ACTION_WORDS), payload.delta, now, now, now],
        )
      })
    },

    async reset_action_counter(payload) {
      return mutate(ctx, 'reset_action_counter', payload, async (conn) => {
        const row = await loadRow(conn, payload.scopeType, payload.scopeKey, true)
        if (!row) return
        const currentEpoch = Math.max(1, Number(row.counter_epoch) || 1)
        if (currentEpoch !== payload.expectedCounterEpoch) throw revisionConflict('动作计数器轮次', currentEpoch)
        await conn.execute(
          `UPDATE action_counters SET click_count = 0, last_clicked_at_ms = NULL,
           counter_epoch = counter_epoch + 1, updated_at_ms = ? WHERE scope_type = ? AND scope_key = ?`,
          [Date.now(), payload.scopeType, payload.scopeKey],
        )
      })
    },
  }
}
