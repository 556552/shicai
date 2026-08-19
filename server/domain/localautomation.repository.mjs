import { randomUUID } from 'node:crypto'
import {
  createLocalAutomationAgentToken,
  createLocalAutomationLeaseToken,
  createLocalAutomationPairingCode,
  isoTime,
  localAutomationActionForRecipe,
  localAutomationPreviewSummary,
  localAutomationRequiredCapability,
  localAutomationResultSummary,
  localAutomationSecretHash,
  localAutomationSecretMatches,
  normalizeLocalAutomationPreview,
  parseLocalAutomationJson,
  LOCAL_AUTOMATION_DEVICE_OFFLINE_MS,
  LOCAL_AUTOMATION_JOB_LEASE_MS,
} from '../runtime/local-automation.mjs'

const ACTIVE_DEVICE_STATUS = 'active'
const TERMINAL_STATUSES = new Set(['completed', 'partial', 'failed', 'cancelled'])
const APPROVABLE_PLAN_STATUSES = new Set(['draft', 'awaiting_approval'])
const CLAIMABLE_JOB_STATUS = 'queued'
const STATE_LIMIT = 100
const EXPIRED_PLAN_MESSAGE = '计划已过期，未向本机设备下发动作'
const HEARTBEAT_PERSIST_MS = 60 * 1_000
const RECIPE_DISABLED_PLAN_MESSAGE = '配方已停用，未向本机设备下发动作'
const RECIPE_DELETED_PLAN_MESSAGE = '配方已删除，未向本机设备下发动作'

function numberId(value) {
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0 ? id : 0
}

function json(value) {
  return JSON.stringify(value ?? {})
}

function actorFor(ctx, req, payload) {
  const actor = typeof ctx.actorLabel === 'function' ? ctx.actorLabel(req, payload) : '本地用户'
  return `${actor ?? '本地用户'}`.slice(0, 160)
}

function userError(message, code = 'LOCAL_AUTOMATION_INVALID') {
  const error = new Error(message)
  error.code = code
  error.statusCode = 400
  return error
}

function conflictError(message) {
  const error = userError(message, 'LOCAL_AUTOMATION_CONFLICT')
  error.statusCode = 409
  return error
}

function agentAuthenticationError() {
  const error = new Error('设备身份验证失败')
  error.code = 'LOCAL_AUTOMATION_AGENT_UNAUTHORIZED'
  error.statusCode = 401
  return error
}

function pairingAuthenticationError() {
  const error = new Error('配对信息无效或已过期')
  error.code = 'LOCAL_AUTOMATION_PAIRING_INVALID'
  error.statusCode = 401
  return error
}

function leaseAuthenticationError() {
  const error = new Error('任务租约无效或已过期')
  error.code = 'LOCAL_AUTOMATION_LEASE_INVALID'
  error.statusCode = 401
  return error
}

function recipeFromRow(row) {
  if (!row) return null
  return {
    id: numberId(row.id),
    revision: Math.max(1, Number(row.revision) || 1),
    name: row.name ?? '',
    recipeType: row.recipe_type ?? '',
    definition: parseLocalAutomationJson(row.definition_json, {}),
    enabled: Number(row.enabled) !== 0,
    createdAt: isoTime(row.created_at_ms),
    updatedAt: isoTime(row.updated_at_ms),
  }
}

function deviceIsStale(device, now = Date.now()) {
  const lastSeenAtMs = Number(device?.last_seen_at_ms)
  return Number.isFinite(lastSeenAtMs) && lastSeenAtMs > 0
    && lastSeenAtMs <= now - LOCAL_AUTOMATION_DEVICE_OFFLINE_MS
}

function deviceIsAvailable(device, now = Date.now()) {
  return Boolean(device) && device.status === ACTIVE_DEVICE_STATUS && !deviceIsStale(device, now)
}

function deviceHeartbeatNeedsPersistence(device, now = Date.now()) {
  const lastSeenAtMs = Number(device?.last_seen_at_ms)
  return !Number.isFinite(lastSeenAtMs) || lastSeenAtMs <= now - HEARTBEAT_PERSIST_MS
}

function deviceFromRow(row, now = Date.now()) {
  if (!row) return null
  const storedStatus = row.status ?? 'unknown'
  return {
    id: row.id ?? '',
    label: row.label ?? '',
    platform: row.platform ?? 'unknown',
    capabilities: parseLocalAutomationJson(row.capabilities_json, []),
    status: storedStatus === ACTIVE_DEVICE_STATUS && deviceIsStale(row, now) ? 'offline' : storedStatus,
    agentVersion: row.agent_version ?? '',
    pairedAt: isoTime(row.paired_at_ms),
    lastSeenAt: isoTime(row.last_seen_at_ms),
    revokedAt: isoTime(row.revoked_at_ms),
  }
}

function recipeSnapshotFromPlan(row) {
  return parseLocalAutomationJson(row.recipe_snapshot_json, {})
}

function planFromRow(row) {
  if (!row) return null
  const recipe = recipeSnapshotFromPlan(row)
  const preview = parseLocalAutomationJson(row.preview_json, [])
  return {
    id: numberId(row.id),
    recipeId: row.recipe_id === null || row.recipe_id === undefined ? null : numberId(row.recipe_id),
    recipe: {
      id: recipe.id ?? null,
      name: recipe.name ?? '',
      recipeType: recipe.recipeType ?? '',
      definition: recipe.definition ?? {},
    },
    deviceId: row.device_id ?? '',
    status: row.status ?? 'draft',
    statusMessage: row.status_message ?? '',
    dryRun: Number(row.dry_run) !== 0,
    input: parseLocalAutomationJson(row.input_json, {}),
    preview,
    previewSummary: localAutomationPreviewSummary(Array.isArray(preview) ? preview : []),
    action: row.action_kind ?? '',
    actionPayload: parseLocalAutomationJson(row.action_payload_json, {}),
    expiresAt: isoTime(row.expires_at_ms),
    createdBy: row.created_by ?? '',
    approvedBy: row.approved_by ?? '',
    approvedAt: isoTime(row.approved_at_ms),
    cancelledAt: isoTime(row.cancelled_at_ms),
    createdAt: isoTime(row.created_at_ms),
    updatedAt: isoTime(row.updated_at_ms),
  }
}

function jobFromRow(row) {
  if (!row?.job_id) return null
  const itemResults = parseLocalAutomationJson(row.item_results_json, [])
  return {
    id: row.job_id,
    status: row.job_status ?? 'queued',
    statusMessage: row.job_status_message ?? '',
    claimedAt: isoTime(row.job_claimed_at_ms),
    leaseExpiresAt: isoTime(row.job_lease_expires_at_ms),
    completedAt: isoTime(row.job_completed_at_ms),
    cancelRequestedAt: isoTime(row.job_cancel_requested_at_ms),
    itemResults,
    resultSummary: localAutomationResultSummary(Array.isArray(itemResults) ? itemResults : []),
  }
}

function runFromRow(row) {
  if (!row) return null
  return {
    id: numberId(row.id),
    planId: numberId(row.plan_id),
    deviceId: row.device_id ?? '',
    status: row.status ?? 'queued',
    statusMessage: row.status_message ?? '',
    action: row.action_kind ?? '',
    actionPayload: parseLocalAutomationJson(row.action_payload_json, {}),
    createdAt: isoTime(row.created_at_ms),
    updatedAt: isoTime(row.updated_at_ms),
    completedAt: isoTime(row.completed_at_ms),
    job: jobFromRow(row),
  }
}

async function inTransaction(conn, work) {
  await conn.beginTransaction()
  try {
    const result = await work()
    await conn.commit()
    return result
  } catch (error) {
    await conn.rollback().catch(() => undefined)
    throw error
  }
}

async function appendEvent(conn, {
  entityId,
  entityType,
  eventType,
  actor = 'system',
  details = {},
  now = Date.now(),
}) {
  await conn.execute(
    `INSERT INTO local_automation_events
      (entity_type, entity_id, event_type, actor, details_json, created_at_ms)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [entityType, `${entityId}`, eventType, `${actor}`.slice(0, 160), json(details), now],
  )
}

async function loadRecipe(conn, id, forUpdate = false) {
  const [rows] = await conn.execute(
    `SELECT * FROM local_automation_recipes
     WHERE id = ? AND deleted_at_ms IS NULL LIMIT 1${forUpdate ? ' FOR UPDATE' : ''}`,
    [id],
  )
  return recipeFromRow(rows[0])
}

async function loadDevice(conn, id, forUpdate = false) {
  const [rows] = await conn.execute(
    `SELECT * FROM local_automation_devices WHERE id = ? LIMIT 1${forUpdate ? ' FOR UPDATE' : ''}`,
    [id],
  )
  return rows[0] ?? null
}

async function loadPairing(conn, id, forUpdate = false) {
  const [rows] = await conn.execute(
    `SELECT * FROM local_automation_pairings WHERE id = ? LIMIT 1${forUpdate ? ' FOR UPDATE' : ''}`,
    [id],
  )
  return rows[0] ?? null
}

async function loadPlan(conn, id, forUpdate = false) {
  const [rows] = await conn.execute(
    `SELECT * FROM local_automation_plans WHERE id = ? LIMIT 1${forUpdate ? ' FOR UPDATE' : ''}`,
    [id],
  )
  return rows[0] ?? null
}

const RUN_SELECT = `
  SELECT r.*,
    j.id AS job_id, j.status AS job_status, j.status_message AS job_status_message,
    j.claimed_at_ms AS job_claimed_at_ms, j.lease_expires_at_ms AS job_lease_expires_at_ms,
    j.completed_at_ms AS job_completed_at_ms, j.cancel_requested_at_ms AS job_cancel_requested_at_ms,
    j.item_results_json
  FROM local_automation_runs r
  LEFT JOIN local_automation_jobs j ON j.run_id = r.id`

async function loadRun(conn, id, forUpdate = false) {
  const [rows] = await conn.execute(
    `${RUN_SELECT} WHERE r.id = ? LIMIT 1${forUpdate ? ' FOR UPDATE' : ''}`,
    [id],
  )
  return rows[0] ?? null
}

function assertDeviceSupportsAction(device, action, actionPayload) {
  const capabilities = parseLocalAutomationJson(device.capabilities_json, [])
  const requiredCapability = localAutomationRequiredCapability(action, actionPayload)
  if (!Array.isArray(capabilities) || !capabilities.includes(requiredCapability)) {
    throw userError('目标设备不支持此自动化动作', 'LOCAL_AUTOMATION_DEVICE_CAPABILITY_MISSING')
  }
}

async function assertAgentDevice(conn, deviceId, agentToken, forUpdate = false) {
  const device = await loadDevice(conn, deviceId, forUpdate)
  // 即使设备不存在也计算一次摘要，避免把“设备不存在”和“令牌错误”暴露成可区分的 API。
  const validToken = localAutomationSecretMatches(device?.agent_token_hash ?? '0'.repeat(64), agentToken)
  if (!device || device.status !== ACTIVE_DEVICE_STATUS || !validToken) throw agentAuthenticationError()
  return device
}

async function assertPairingClaim(conn, payload, now = Date.now(), forUpdate = false) {
  const pairing = await loadPairing(conn, payload.pairingId, forUpdate)
  // 即使配对记录不存在也计算摘要，避免暴露有效配对编号。
  const pairingValid = localAutomationSecretMatches(
    pairing?.pairing_code_hash ?? '0'.repeat(64),
    payload.pairingCode,
  )
  if (!pairing || pairing.status !== 'pending' || Number(pairing.expires_at_ms) <= now || !pairingValid) {
    throw pairingAuthenticationError()
  }
  return pairing
}

async function assertAgentJobLease(conn, payload, { now = Date.now(), forUpdate = false } = {}) {
  const [rows] = await conn.execute(
    `SELECT j.*, r.plan_id, r.status AS run_status, p.status AS plan_status
     FROM local_automation_jobs j
     INNER JOIN local_automation_runs r ON r.id = j.run_id
     INNER JOIN local_automation_plans p ON p.id = r.plan_id
     WHERE j.id = ? AND j.device_id = ? LIMIT 1${forUpdate ? ' FOR UPDATE' : ''}`,
    [payload.jobId, payload.deviceId],
  )
  const job = rows[0]
  const leaseValid = localAutomationSecretMatches(job?.lease_token_hash ?? '0'.repeat(64), payload.leaseToken)
  // 终态重试只接受同一持有者的原始租约，避免网络重试把最终结果误报成认证失败。
  if (!job || !leaseValid || (!isTerminal(job.status) && Number(job.lease_expires_at_ms ?? 0) <= now)) {
    throw leaseAuthenticationError()
  }
  return job
}

async function hasClaimableJob(conn, deviceId, now = Date.now()) {
  const [rows] = await conn.execute(
    `SELECT j.id
     FROM local_automation_jobs j
     INNER JOIN local_automation_runs r ON r.id = j.run_id
     INNER JOIN local_automation_plans p ON p.id = r.plan_id
     WHERE j.device_id = ? AND j.status = ? AND r.status = 'queued' AND p.status = 'queued'
       AND p.expires_at_ms > ?
     ORDER BY j.created_at_ms ASC, j.id ASC LIMIT 1`,
    [deviceId, CLAIMABLE_JOB_STATUS, now],
  )
  return Boolean(rows[0])
}

async function claimNeedsDeviceStateSweep(conn, deviceId, now = Date.now()) {
  const [rows] = await conn.execute(
    `SELECT 1
     FROM local_automation_plans p
     WHERE p.device_id = ?
       AND p.status IN ('draft', 'awaiting_approval', 'queued', 'claimed', 'running')
       AND p.expires_at_ms <= ?
     UNION ALL
     SELECT 1
     FROM local_automation_jobs j
     INNER JOIN local_automation_runs r ON r.id = j.run_id
     WHERE j.device_id = ?
       AND j.status IN ('claimed', 'running')
       AND j.lease_expires_at_ms IS NOT NULL AND j.lease_expires_at_ms <= ?
       AND r.status IN ('claimed', 'running')
     LIMIT 1`,
    [deviceId, now, deviceId, now],
  )
  return Boolean(rows[0])
}

function assertPlanMatchingSafety(actionPayload, previews) {
  const tracks = Array.isArray(actionPayload?.tracks) ? actionPayload.tracks : []
  const matchStrategy = `${actionPayload?.matchStrategy ?? ''}`
  if (!tracks.length) throw userError('自动化计划不包含可执行歌曲', 'LOCAL_AUTOMATION_PLAN_INVALID')
  if (matchStrategy === 'strict' && tracks.some((track) => !`${track?.artist ?? ''}`.trim() || !`${track?.album ?? ''}`.trim())) {
    throw userError('严格匹配需要为每首歌曲填写歌手和专辑', 'LOCAL_AUTOMATION_MATCH_METADATA_REQUIRED')
  }
  if (matchStrategy !== 'manual_review') return

  const previewsByIndex = new Map(
    (Array.isArray(previews) ? previews : []).map((preview) => [Number(preview?.sourceIndex), preview]),
  )
  const manuallyReviewed = tracks.every((track, sourceIndex) => {
    const preview = previewsByIndex.get(sourceIndex)
    const catalogId = `${preview?.catalogId ?? track?.catalogId ?? ''}`.trim()
    return preview?.manualReviewConfirmed === true
      && Boolean(catalogId)
      && Boolean(`${track?.artist ?? ''}`.trim())
      && Boolean(`${track?.album ?? ''}`.trim())
  })
  if (!manuallyReviewed) {
    throw userError(
      '手动复核配方需要逐首确认目录候选，并填写歌手和专辑；目录候选仍会在本机 Music 资料库中重新确认',
      'LOCAL_AUTOMATION_MANUAL_REVIEW_REQUIRED',
    )
  }
}

async function cancelPendingPlansForRecipe(conn, recipeId, {
  now = Date.now(),
  actor = 'system',
  message = RECIPE_DISABLED_PLAN_MESSAGE,
  eventType = 'recipe_unavailable',
} = {}) {
  const [rows] = await conn.execute(
    `SELECT id FROM local_automation_plans
     WHERE recipe_id = ? AND status IN ('draft', 'awaiting_approval') FOR UPDATE`,
    [recipeId],
  )
  if (!rows.length) return 0
  await conn.execute(
    `UPDATE local_automation_plans
     SET status = 'cancelled', status_message = ?, cancelled_at_ms = ?, updated_at_ms = ?
     WHERE recipe_id = ? AND status IN ('draft', 'awaiting_approval')`,
    [message, now, now, recipeId],
  )
  for (const row of rows) {
    await appendEvent(conn, {
      entityType: 'plan', entityId: row.id, eventType, actor, now,
      details: { recipeId: numberId(recipeId), message },
    })
  }
  return rows.length
}

async function expirePlans(conn, now) {
  const [rows] = await conn.execute(
    `SELECT p.id, r.id AS run_id, j.id AS job_id, j.status AS job_status
     FROM local_automation_plans p
     LEFT JOIN local_automation_runs r ON r.plan_id = p.id
     LEFT JOIN local_automation_jobs j ON j.run_id = r.id
     WHERE p.status IN ('draft', 'awaiting_approval', 'queued', 'claimed', 'running')
       AND p.expires_at_ms <= ?
     ORDER BY p.id ASC
     LIMIT 100 FOR UPDATE`,
    [now],
  )
  for (const row of rows) {
    await conn.execute(
      `UPDATE local_automation_plans
       SET status = 'cancelled', status_message = ?, cancelled_at_ms = ?, updated_at_ms = ?
       WHERE id = ? AND status <> 'cancelled'`,
      [EXPIRED_PLAN_MESSAGE, now, now, row.id],
    )
    if (row.run_id) {
      await conn.execute(
        `UPDATE local_automation_runs
         SET status = 'cancelled', status_message = ?, completed_at_ms = ?, updated_at_ms = ?
         WHERE id = ? AND status NOT IN ('completed', 'partial', 'failed', 'cancelled')`,
        [EXPIRED_PLAN_MESSAGE, now, now, row.run_id],
      )
    }
    if (row.job_id) {
      const jobStatus = `${row.job_status ?? ''}`
      await conn.execute(
        `UPDATE local_automation_jobs
         SET status = ?, status_message = ?, cancel_requested_at_ms = ?, completed_at_ms = ?, updated_at_ms = ?
         WHERE id = ?`,
        [jobStatus === 'queued' ? 'cancelled' : jobStatus, EXPIRED_PLAN_MESSAGE, now,
          jobStatus === 'queued' ? now : null, now, row.job_id],
      )
    }
    await appendEvent(conn, {
      entityType: 'plan', entityId: row.id, eventType: 'expired', now,
      details: { message: EXPIRED_PLAN_MESSAGE },
    })
  }
  return rows.length
}

async function requeueExpiredLeases(conn, now, deviceId = null) {
  const scopedDevice = `${deviceId ?? ''}`.trim()
  const [rows] = await conn.execute(
    `SELECT j.id, j.run_id, r.plan_id
     FROM local_automation_jobs j
     INNER JOIN local_automation_runs r ON r.id = j.run_id
     WHERE j.status IN ('claimed', 'running')
       ${scopedDevice ? 'AND j.device_id = ?' : ''}
       AND j.lease_expires_at_ms IS NOT NULL AND j.lease_expires_at_ms <= ?
       AND r.status IN ('claimed', 'running')
     ORDER BY j.updated_at_ms ASC
     LIMIT 20 FOR UPDATE`,
    scopedDevice ? [scopedDevice, now] : [now],
  )
  for (const row of rows) {
    await conn.execute(
      `UPDATE local_automation_jobs
       SET status = 'queued', status_message = '设备租约已过期，等待重新领取',
         lease_token_hash = NULL, lease_expires_at_ms = NULL, claimed_at_ms = NULL, updated_at_ms = ?
       WHERE id = ?`,
      [now, row.id],
    )
    await conn.execute(
      `UPDATE local_automation_runs SET status = 'queued', status_message = '设备租约已过期，等待重新领取', updated_at_ms = ?
       WHERE id = ?`,
      [now, row.run_id],
    )
    await conn.execute(
      `UPDATE local_automation_plans SET status = 'queued', status_message = '设备租约已过期，等待重新领取', updated_at_ms = ?
       WHERE id = ?`,
      [now, row.plan_id],
    )
    await appendEvent(conn, {
      entityType: 'job', entityId: row.id, eventType: 'lease_expired', now,
      details: scopedDevice ? { deviceId: scopedDevice } : {},
    })
  }
  return rows.length
}

export async function sweepExpiredLocalAutomationState({ withConfiguredConn, now = Date.now() } = {}) {
  if (typeof withConfiguredConn !== 'function') throw new Error('本机自动化清扫缺少数据库连接')
  const sweepAtMs = Number.isFinite(Number(now)) ? Number(now) : Date.now()
  return withConfiguredConn((conn) => inTransaction(conn, async () => {
    const expiredPlanCount = await expirePlans(conn, sweepAtMs)
    const requeuedLeaseCount = await requeueExpiredLeases(conn, sweepAtMs)
    return {
      changed: expiredPlanCount > 0 || requeuedLeaseCount > 0,
      expiredPlanCount,
      requeuedLeaseCount,
    }
  }))
}

function resultIndexesAreValid(actionPayload, itemResults) {
  const tracks = Array.isArray(actionPayload?.tracks) ? actionPayload.tracks : []
  return itemResults.every((result) => Number(result.sourceIndex) >= 0 && Number(result.sourceIndex) < tracks.length)
}

function resultIndexesCoverAllTracks(actionPayload, itemResults) {
  const tracks = Array.isArray(actionPayload?.tracks) ? actionPayload.tracks : []
  if (!tracks.length || itemResults.length !== tracks.length) return false
  const indexes = new Set(itemResults.map((result) => Number(result.sourceIndex)))
  return indexes.size === tracks.length && tracks.every((_track, index) => indexes.has(index))
}

function isTerminal(status) {
  return TERMINAL_STATUSES.has(`${status ?? ''}`)
}

export function createLocalAutomationRepository(ctx) {
  const { withConfiguredConn } = ctx
  const withReadConn = ctx.withConfiguredReadConn ?? withConfiguredConn

  return {
    async load_local_automation_state() {
      return withReadConn(async (conn) => {
        const [[recipeRows], [deviceRows], [planRows], [runRows]] = await Promise.all([
          conn.query(
            `SELECT * FROM local_automation_recipes WHERE deleted_at_ms IS NULL
             ORDER BY updated_at_ms DESC, id DESC LIMIT ${STATE_LIMIT}`,
          ),
          conn.query(
            `SELECT * FROM local_automation_devices
             ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END,
             last_seen_at_ms DESC, paired_at_ms DESC, id DESC LIMIT ${STATE_LIMIT}`,
          ),
          conn.query(
            `SELECT * FROM local_automation_plans
             ORDER BY updated_at_ms DESC, id DESC LIMIT ${STATE_LIMIT}`,
          ),
          conn.query(
            `${RUN_SELECT} ORDER BY r.updated_at_ms DESC, r.id DESC LIMIT ${STATE_LIMIT}`,
          ),
        ])
        return {
          recipes: recipeRows.map(recipeFromRow),
          devices: deviceRows.map((row) => deviceFromRow(row)),
          plans: planRows.map(planFromRow),
          runs: runRows.map(runFromRow),
        }
      })
    },

    async create_local_automation_recipe(payload, req) {
      return withConfiguredConn((conn) => inTransaction(conn, async () => {
        const now = Date.now()
        const actor = actorFor(ctx, req, payload)
        const [result] = await conn.execute(
          `INSERT INTO local_automation_recipes
           (revision, name, recipe_type, enabled, definition_json, created_by, created_at_ms, updated_at_ms)
           VALUES (1, ?, ?, ?, ?, ?, ?, ?)`,
          [payload.name, payload.recipeType, payload.enabled ? 1 : 0, json(payload.definition), actor, now, now],
        )
        const id = numberId(result.insertId)
        await appendEvent(conn, {
          entityType: 'recipe', entityId: id, eventType: 'created', actor, now,
          details: { recipeType: payload.recipeType, enabled: payload.enabled },
        })
        return { recipe: await loadRecipe(conn, id) }
      }))
    },

    async update_local_automation_recipe(payload, req) {
      return withConfiguredConn((conn) => inTransaction(conn, async () => {
        const current = await loadRecipe(conn, payload.id, true)
        if (!current) throw userError('自动化配方不存在', 'LOCAL_AUTOMATION_RECIPE_NOT_FOUND')
        if (payload.expectedRevision !== undefined && current.revision !== payload.expectedRevision) {
          throw conflictError('自动化配方已更新，请刷新后重试')
        }
        const now = Date.now()
        const actor = actorFor(ctx, req, payload)
        await conn.execute(
          `UPDATE local_automation_recipes
           SET revision = revision + 1, name = ?, recipe_type = ?, enabled = ?, definition_json = ?, updated_at_ms = ?
           WHERE id = ?`,
          [payload.name, payload.recipeType, payload.enabled ? 1 : 0, json(payload.definition), now, payload.id],
        )
        const cancelledPlanCount = payload.enabled
          ? 0
          : await cancelPendingPlansForRecipe(conn, payload.id, {
              actor,
              now,
              message: RECIPE_DISABLED_PLAN_MESSAGE,
              eventType: 'recipe_disabled',
            })
        await appendEvent(conn, {
          entityType: 'recipe', entityId: payload.id, eventType: 'updated', actor, now,
          details: { recipeType: payload.recipeType, enabled: payload.enabled, cancelledPlanCount },
        })
        return { recipe: await loadRecipe(conn, payload.id), cancelledPlanCount }
      }))
    },

    async delete_local_automation_recipe(payload, req) {
      return withConfiguredConn((conn) => inTransaction(conn, async () => {
        const current = await loadRecipe(conn, payload.id, true)
        if (!current) throw userError('自动化配方不存在', 'LOCAL_AUTOMATION_RECIPE_NOT_FOUND')
        const now = Date.now()
        const actor = actorFor(ctx, req, payload)
        // 已批准的任务保留其快照和审计；仅未批准的计划会随配方一并撤销。
        await conn.execute(
          `UPDATE local_automation_recipes SET enabled = 0, deleted_at_ms = ?, updated_at_ms = ? WHERE id = ?`,
          [now, now, payload.id],
        )
        const cancelledPlanCount = await cancelPendingPlansForRecipe(conn, payload.id, {
          actor,
          now,
          message: RECIPE_DELETED_PLAN_MESSAGE,
          eventType: 'recipe_deleted',
        })
        await appendEvent(conn, {
          entityType: 'recipe', entityId: payload.id, eventType: 'deleted', actor, now,
          details: { name: current.name, cancelledPlanCount },
        })
        return { deleted: true, id: payload.id, cancelledPlanCount }
      }))
    },

    async create_local_automation_pairing(payload, req) {
      return withConfiguredConn((conn) => inTransaction(conn, async () => {
        const now = Date.now()
        const actor = actorFor(ctx, req, payload)
        const pairingId = `pair_${randomUUID()}`
        const pairingCode = createLocalAutomationPairingCode()
        const expiresAtMs = now + payload.expiresInMinutes * 60 * 1_000
        await conn.execute(
          `UPDATE local_automation_pairings SET status = 'expired', updated_at_ms = ?
           WHERE status = 'pending' AND expires_at_ms <= ?`,
          [now, now],
        )
        await conn.execute(
          `INSERT INTO local_automation_pairings
           (id, device_label, platform, capabilities_json, pairing_code_hash, status, expires_at_ms,
            created_by, created_at_ms, updated_at_ms)
           VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)`,
          [pairingId, payload.deviceLabel, payload.platform, json(payload.capabilities),
            localAutomationSecretHash(pairingCode.replaceAll('-', '').toUpperCase()), expiresAtMs, actor, now, now],
        )
        await appendEvent(conn, {
          entityType: 'pairing', entityId: pairingId, eventType: 'created', actor, now,
          details: { deviceLabel: payload.deviceLabel, platform: payload.platform, capabilities: payload.capabilities },
        })
        return {
          pairing: {
            id: pairingId,
            deviceLabel: payload.deviceLabel,
            platform: payload.platform,
            capabilities: payload.capabilities,
            expiresAt: isoTime(expiresAtMs),
          },
          // 这是唯一返回明文配对码的路径，持久化层仅保存其 SHA-256 摘要。
          pairingCode,
        }
      }))
    },

    async claim_local_automation_pairing(payload) {
      // Public pairing traffic must not acquire SQLite's global writer lock until the
      // one-time code has been checked on a read connection. Recheck under lock below
      // keeps the actual claim single-use when two valid requests race.
      await withReadConn((conn) => assertPairingClaim(conn, payload))
      return withConfiguredConn((conn) => inTransaction(conn, async () => {
        const now = Date.now()
        const pairing = await assertPairingClaim(conn, payload, now, true)
        const deviceId = `device_${randomUUID()}`
        const agentToken = createLocalAutomationAgentToken()
        const capabilities = parseLocalAutomationJson(pairing.capabilities_json, [])
        await conn.execute(
          `INSERT INTO local_automation_devices
           (id, label, platform, capabilities_json, public_key, agent_token_hash, agent_version, status,
            paired_at_ms, last_seen_at_ms, created_at_ms, updated_at_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`,
          // public_key is a legacy NOT NULL migration column. Device authentication is
          // exclusively the agent token, so no unused key metadata is collected.
          [deviceId, pairing.device_label, pairing.platform, json(capabilities), '',
            localAutomationSecretHash(agentToken), payload.agentVersion, now, now, now, now],
        )
        await conn.execute(
          `UPDATE local_automation_pairings
           SET status = 'claimed', device_id = ?, claimed_at_ms = ?, updated_at_ms = ? WHERE id = ?`,
          [deviceId, now, now, pairing.id],
        )
        await appendEvent(conn, {
          entityType: 'pairing', entityId: pairing.id, eventType: 'claimed', now,
          actor: `device:${deviceId}`,
          details: { deviceId, agentVersion: payload.agentVersion },
        })
        await appendEvent(conn, {
          entityType: 'device', entityId: deviceId, eventType: 'paired', now,
          actor: `device:${deviceId}`,
          details: { pairingId: pairing.id, platform: pairing.platform, capabilities },
        })
        return {
          device: deviceFromRow(await loadDevice(conn, deviceId)),
          // 设备必须立即将 token 写入系统钥匙串；后端不会再次显示或恢复它。
          agentToken,
        }
      }))
    },

    async revoke_local_automation_device(payload, req) {
      return withConfiguredConn((conn) => inTransaction(conn, async () => {
        const current = await loadDevice(conn, payload.deviceId, true)
        if (!current) throw userError('自动化设备不存在', 'LOCAL_AUTOMATION_DEVICE_NOT_FOUND')
        const now = Date.now()
        const actor = actorFor(ctx, req, payload)
        await conn.execute(
          `UPDATE local_automation_devices
           SET status = 'revoked', agent_token_hash = NULL, revoked_at_ms = ?, updated_at_ms = ? WHERE id = ?`,
          [now, now, payload.deviceId],
        )
        const [pendingPlans] = await conn.execute(
          `SELECT id FROM local_automation_plans
           WHERE device_id = ? AND status IN ('draft', 'awaiting_approval') FOR UPDATE`,
          [payload.deviceId],
        )
        await conn.execute(
          `UPDATE local_automation_plans
           SET status = 'cancelled', status_message = '设备已撤销', cancelled_at_ms = ?, updated_at_ms = ?
           WHERE device_id = ? AND status IN ('draft', 'awaiting_approval')`,
          [now, now, payload.deviceId],
        )
        const [runs] = await conn.execute(
          `SELECT id, plan_id FROM local_automation_runs
           WHERE device_id = ? AND status NOT IN ('completed', 'partial', 'failed', 'cancelled') FOR UPDATE`,
          [payload.deviceId],
        )
        for (const run of runs) {
          await conn.execute(
            `UPDATE local_automation_runs SET status = 'cancelled', status_message = '设备已撤销', completed_at_ms = ?, updated_at_ms = ? WHERE id = ?`,
            [now, now, run.id],
          )
          await conn.execute(
            `UPDATE local_automation_plans SET status = 'cancelled', status_message = '设备已撤销', cancelled_at_ms = ?, updated_at_ms = ? WHERE id = ?`,
            [now, now, run.plan_id],
          )
          await conn.execute(
            `UPDATE local_automation_jobs
             SET status = 'cancelled', status_message = '设备已撤销', lease_token_hash = NULL,
                 lease_expires_at_ms = NULL, cancel_requested_at_ms = ?, completed_at_ms = ?, updated_at_ms = ?
             WHERE run_id = ? AND status NOT IN ('completed', 'partial', 'failed', 'cancelled')`,
            [now, now, now, run.id],
          )
        }
        await appendEvent(conn, {
          entityType: 'device', entityId: payload.deviceId, eventType: 'revoked', actor, now,
          details: { cancelledPlanCount: pendingPlans.length, cancelledRunCount: runs.length },
        })
        return { device: deviceFromRow(await loadDevice(conn, payload.deviceId)), revoked: true }
      }))
    },

    async agent_heartbeat_local_automation_device(payload) {
      // Public agent endpoints authenticate on the reader before opening a write
      // transaction, then recheck below so revocation races remain safe.
      const readDevice = await withReadConn((conn) => assertAgentDevice(conn, payload.deviceId, payload.agentToken))
      const readNow = Date.now()
      const requestedVersion = payload.agentVersion || readDevice.agent_version || ''
      if (readDevice.agent_version === requestedVersion && !deviceHeartbeatNeedsPersistence(readDevice, readNow)) {
        return { ok: true, serverTime: isoTime(readNow), changed: false }
      }
      return withConfiguredConn((conn) => inTransaction(conn, async () => {
        const device = await assertAgentDevice(conn, payload.deviceId, payload.agentToken, true)
        const now = Date.now()
        const agentVersion = payload.agentVersion || device.agent_version || ''
        const changed = device.agent_version !== agentVersion || deviceHeartbeatNeedsPersistence(device, now)
        if (changed) {
          await conn.execute(
            `UPDATE local_automation_devices SET last_seen_at_ms = ?, agent_version = ?, updated_at_ms = ? WHERE id = ?`,
            [now, agentVersion, now, payload.deviceId],
          )
        }
        return { ok: true, serverTime: isoTime(now), changed }
      }))
    },

    async create_local_automation_plan(payload, req) {
      return withConfiguredConn((conn) => inTransaction(conn, async () => {
        const now = Date.now()
        const recipe = await loadRecipe(conn, payload.recipeId, true)
        if (!recipe || !recipe.enabled) throw userError('自动化配方不存在或未启用', 'LOCAL_AUTOMATION_RECIPE_UNAVAILABLE')
        const device = await loadDevice(conn, payload.deviceId, true)
        if (!deviceIsAvailable(device, now)) {
          throw userError('目标自动化设备不可用', 'LOCAL_AUTOMATION_DEVICE_UNAVAILABLE')
        }
        const { action, actionPayload } = localAutomationActionForRecipe(recipe, payload.tracks, payload.target)
        assertDeviceSupportsAction(device, action, actionPayload)
        const previews = normalizeLocalAutomationPreview(payload.tracks, payload.previews)
        assertPlanMatchingSafety(actionPayload, previews)
        const status = payload.dryRun ? 'draft' : 'awaiting_approval'
        const actor = actorFor(ctx, req, payload)
        const expiresAtMs = now + payload.expiresInMinutes * 60 * 1_000
        const recipeSnapshot = {
          id: recipe.id,
          name: recipe.name,
          recipeType: recipe.recipeType,
          definition: recipe.definition,
          revision: recipe.revision,
        }
        const [result] = await conn.execute(
          `INSERT INTO local_automation_plans
           (recipe_id, recipe_snapshot_json, device_id, status, status_message, dry_run, input_json,
            preview_json, action_kind, action_payload_json, expires_at_ms, created_by, created_at_ms, updated_at_ms)
           VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [recipe.id, json(recipeSnapshot), payload.deviceId, status, payload.dryRun ? 1 : 0,
            json({ tracks: payload.tracks, target: payload.target }), json(previews), action, json(actionPayload),
            expiresAtMs, actor, now, now],
        )
        const planId = numberId(result.insertId)
        await appendEvent(conn, {
          entityType: 'plan', entityId: planId, eventType: 'created', actor, now,
          details: {
            recipeId: recipe.id,
            deviceId: payload.deviceId,
            dryRun: payload.dryRun,
            action,
            previewSummary: localAutomationPreviewSummary(previews),
          },
        })
        return { plan: planFromRow(await loadPlan(conn, planId)) }
      }))
    },

    async approve_local_automation_plan(payload, req) {
      const outcome = await withConfiguredConn((conn) => inTransaction(conn, async () => {
        const now = Date.now()
        // Recipe mutations lock recipe then plans. Probe without a lock first, then
        // take recipe, device, and plan locks in a stable order across revocation.
        const planProbe = await loadPlan(conn, payload.planId)
        if (!planProbe) throw userError('自动化计划不存在', 'LOCAL_AUTOMATION_PLAN_NOT_FOUND')
        const recipe = planProbe.recipe_id === null || planProbe.recipe_id === undefined
          ? null
          : await loadRecipe(conn, planProbe.recipe_id, true)
        const device = await loadDevice(conn, planProbe.device_id, true)
        const planRow = await loadPlan(conn, payload.planId, true)
        if (!planRow) throw userError('自动化计划不存在', 'LOCAL_AUTOMATION_PLAN_NOT_FOUND')
        const plan = planFromRow(planRow)
        if (Number(planRow.expires_at_ms) <= now) throw userError('自动化计划已过期', 'LOCAL_AUTOMATION_PLAN_EXPIRED')
        const [existingRuns] = await conn.execute(
          `SELECT id FROM local_automation_runs WHERE plan_id = ? LIMIT 1 FOR UPDATE`,
          [payload.planId],
        )
        if (existingRuns[0]) {
          return {
            plan: planFromRow(await loadPlan(conn, payload.planId)),
            run: runFromRow(await loadRun(conn, numberId(existingRuns[0].id))),
            reused: true,
          }
        }
        if (!APPROVABLE_PLAN_STATUSES.has(plan.status)) {
          throw conflictError('自动化计划当前不能批准')
        }
        if (!recipe || !recipe.enabled) {
          const actor = actorFor(ctx, req, payload)
          const message = recipe ? RECIPE_DISABLED_PLAN_MESSAGE : RECIPE_DELETED_PLAN_MESSAGE
          await conn.execute(
            `UPDATE local_automation_plans
             SET status = 'cancelled', status_message = ?, cancelled_at_ms = ?, updated_at_ms = ?
             WHERE id = ? AND status IN ('draft', 'awaiting_approval')`,
            [message, now, now, payload.planId],
          )
          await appendEvent(conn, {
            entityType: 'plan', entityId: payload.planId, eventType: 'recipe_unavailable', actor, now,
            details: { recipeId: plan.recipeId, message },
          })
          return { unavailable: true }
        }
        assertPlanMatchingSafety(plan.actionPayload, plan.preview)
        if (!deviceIsAvailable(device, now)) {
          throw userError('目标自动化设备不可用', 'LOCAL_AUTOMATION_DEVICE_UNAVAILABLE')
        }
        assertDeviceSupportsAction(device, plan.action, plan.actionPayload)
        const actor = actorFor(ctx, req, payload)
        const [runResult] = await conn.execute(
          `INSERT INTO local_automation_runs
           (plan_id, device_id, status, status_message, action_kind, action_payload_json, created_at_ms, updated_at_ms)
           VALUES (?, ?, 'queued', '', ?, ?, ?, ?)`,
          [payload.planId, plan.deviceId, plan.action, json(plan.actionPayload), now, now],
        )
        const runId = numberId(runResult.insertId)
        const jobId = `job_${randomUUID()}`
        await conn.execute(
          `INSERT INTO local_automation_jobs
           (id, run_id, device_id, status, status_message, action_kind, action_payload_json, item_results_json,
            created_at_ms, updated_at_ms)
           VALUES (?, ?, ?, 'queued', '', ?, ?, '[]', ?, ?)`,
          [jobId, runId, plan.deviceId, plan.action, json(plan.actionPayload), now, now],
        )
        await conn.execute(
          `UPDATE local_automation_plans
           SET status = 'queued', status_message = '', dry_run = 0, approved_by = ?, approved_at_ms = ?, updated_at_ms = ?
           WHERE id = ?`,
          [actor, now, now, payload.planId],
        )
        await appendEvent(conn, {
          entityType: 'plan', entityId: payload.planId, eventType: 'approved', actor, now,
          details: { runId, jobId, deviceId: plan.deviceId, action: plan.action },
        })
        await appendEvent(conn, {
          entityType: 'job', entityId: jobId, eventType: 'queued', actor, now,
          details: { runId, deviceId: plan.deviceId, action: plan.action },
        })
        return {
          plan: planFromRow(await loadPlan(conn, payload.planId)),
          run: runFromRow(await loadRun(conn, runId)),
          reused: false,
        }
      }))
      if (outcome?.unavailable) {
        throw userError('自动化配方已停用或删除，计划已取消', 'LOCAL_AUTOMATION_RECIPE_UNAVAILABLE')
      }
      return outcome
    },

    async cancel_local_automation_run(payload, req) {
      return withConfiguredConn((conn) => inTransaction(conn, async () => {
        const runRow = await loadRun(conn, payload.runId, true)
        if (!runRow) throw userError('自动化执行不存在', 'LOCAL_AUTOMATION_RUN_NOT_FOUND')
        const run = runFromRow(runRow)
        if (isTerminal(run.status)) return { run, changed: false }
        const now = Date.now()
        const actor = actorFor(ctx, req, payload)
        const reason = payload.reason || '用户已取消执行'
        await conn.execute(
          `UPDATE local_automation_runs
           SET status = 'cancelled', status_message = ?, completed_at_ms = ?, updated_at_ms = ? WHERE id = ?`,
          [reason, now, now, payload.runId],
        )
        await conn.execute(
          `UPDATE local_automation_plans
           SET status = 'cancelled', status_message = ?, cancelled_at_ms = ?, updated_at_ms = ? WHERE id = ?`,
          [reason, now, now, run.planId],
        )
        await conn.execute(
          `UPDATE local_automation_jobs
           SET status = CASE WHEN status = 'queued' THEN 'cancelled' ELSE status END,
               status_message = ?, cancel_requested_at_ms = ?,
               completed_at_ms = CASE WHEN status = 'queued' THEN ? ELSE completed_at_ms END,
               updated_at_ms = ? WHERE run_id = ?`,
          [reason, now, now, now, payload.runId],
        )
        await appendEvent(conn, {
          entityType: 'run', entityId: payload.runId, eventType: 'cancelled', actor, now,
          details: { reason },
        })
        return { run: runFromRow(await loadRun(conn, payload.runId)), changed: true }
      }))
    },

    async agent_claim_local_automation_job(payload) {
      const preflight = await withReadConn(async (conn) => {
        await assertAgentDevice(conn, payload.deviceId, payload.agentToken)
        const now = Date.now()
        return {
          hasJob: await hasClaimableJob(conn, payload.deviceId, now),
          needsSweep: await claimNeedsDeviceStateSweep(conn, payload.deviceId, now),
        }
      })
      // 只读模式不得发起新的本机副作用，且不应为一次空轮询持有写锁。
      if (typeof ctx.accessReadOnly === 'function' && ctx.accessReadOnly()) return { job: null, reason: 'read_only' }
      // 后台清扫负责过期计划/租约；没有可领取任务时不为高频轮询持有 SQLite 写锁。
      if (!preflight.hasJob && !preflight.needsSweep) return { job: null }
      return withConfiguredConn((conn) => inTransaction(conn, async () => {
        const device = await assertAgentDevice(conn, payload.deviceId, payload.agentToken, true)
        const now = Date.now()
        const expiredPlanCount = await expirePlans(conn, now)
        const requeuedLeaseCount = await requeueExpiredLeases(conn, now, payload.deviceId)
        const [rows] = await conn.execute(
          `SELECT j.*, r.plan_id, r.status AS run_status, p.status AS plan_status, p.expires_at_ms
           FROM local_automation_jobs j
           INNER JOIN local_automation_runs r ON r.id = j.run_id
           INNER JOIN local_automation_plans p ON p.id = r.plan_id
           WHERE j.device_id = ? AND j.status = ? AND r.status = 'queued' AND p.status = 'queued'
             AND p.expires_at_ms > ?
           ORDER BY j.created_at_ms ASC, j.id ASC LIMIT 1 FOR UPDATE`,
          [payload.deviceId, CLAIMABLE_JOB_STATUS, now],
        )
        const job = rows[0]
        if (!job) return { job: null, stateChanged: expiredPlanCount > 0 || requeuedLeaseCount > 0 }
        const storedActionPayload = parseLocalAutomationJson(job.action_payload_json, {})
        assertDeviceSupportsAction(device, job.action_kind, storedActionPayload)
        const leaseToken = createLocalAutomationLeaseToken()
        const leaseExpiresAtMs = now + LOCAL_AUTOMATION_JOB_LEASE_MS
        await conn.execute(
          `UPDATE local_automation_jobs
           SET status = 'claimed', status_message = '', lease_token_hash = ?, lease_expires_at_ms = ?,
               claimed_at_ms = ?, updated_at_ms = ? WHERE id = ? AND status = 'queued'`,
          [localAutomationSecretHash(leaseToken), leaseExpiresAtMs, now, now, job.id],
        )
        await conn.execute(
          `UPDATE local_automation_runs SET status = 'claimed', status_message = '', updated_at_ms = ? WHERE id = ?`,
          [now, job.run_id],
        )
        await conn.execute(
          `UPDATE local_automation_plans SET status = 'claimed', status_message = '', updated_at_ms = ? WHERE id = ?`,
          [now, job.plan_id],
        )
        await appendEvent(conn, {
          entityType: 'job', entityId: job.id, eventType: 'claimed', actor: `device:${payload.deviceId}`, now,
          details: { runId: numberId(job.run_id), action: job.action_kind, leaseExpiresAt: isoTime(leaseExpiresAtMs) },
        })
        return {
          jobId: job.id,
          runId: numberId(job.run_id),
          action: job.action_kind,
          // jobId is a server-generated opaque identifier; adapter 可直接用它派生不暴露用户输入的受管播放列表名称。
          actionPayload: { ...storedActionPayload, runId: job.id, jobId: job.id },
          leaseToken,
          leaseExpiresAt: isoTime(leaseExpiresAtMs),
          cancelRequested: false,
        }
      }))
    },

    async agent_report_local_automation_job(payload) {
      await withReadConn(async (conn) => {
        await assertAgentDevice(conn, payload.deviceId, payload.agentToken)
        await assertAgentJobLease(conn, payload)
      })
      return withConfiguredConn((conn) => inTransaction(conn, async () => {
        await assertAgentDevice(conn, payload.deviceId, payload.agentToken, true)
        const now = Date.now()
        const job = await assertAgentJobLease(conn, payload, { now, forUpdate: true })
        const actionPayload = parseLocalAutomationJson(job.action_payload_json, {})
        const terminalReportNeedsAllItems = payload.status !== 'running' && payload.status !== 'cancelled'
        if (!resultIndexesAreValid(actionPayload, payload.itemResults)
          || (terminalReportNeedsAllItems && !resultIndexesCoverAllTracks(actionPayload, payload.itemResults))) {
          throw leaseAuthenticationError()
        }

        if (isTerminal(job.status)) {
          if (job.status !== payload.status) throw leaseAuthenticationError()
          return { accepted: true, status: job.status, alreadyFinal: true, cancelRequested: job.status === 'cancelled' }
        }
        if (Number(job.lease_expires_at_ms ?? 0) <= now) throw leaseAuthenticationError()

        if (job.run_status === 'cancelled' || job.plan_status === 'cancelled' || job.cancel_requested_at_ms) {
          await conn.execute(
            `UPDATE local_automation_jobs
             SET status = 'cancelled', status_message = '执行已取消', item_results_json = ?, completed_at_ms = ?, updated_at_ms = ?
             WHERE id = ?`,
            [json(payload.itemResults), now, now, job.id],
          )
          await appendEvent(conn, {
            entityType: 'job', entityId: job.id, eventType: 'cancel_acknowledged', actor: `device:${payload.deviceId}`, now,
            details: { runId: numberId(job.run_id) },
          })
          return { accepted: true, status: 'cancelled', cancelRequested: true }
        }

        const resultSummary = localAutomationResultSummary(payload.itemResults)
        if (payload.status === 'running') {
          const leaseExpiresAtMs = now + LOCAL_AUTOMATION_JOB_LEASE_MS
          await conn.execute(
            `UPDATE local_automation_jobs
             SET status = 'running', status_message = ?, item_results_json = ?, lease_expires_at_ms = ?, updated_at_ms = ?
             WHERE id = ?`,
            [payload.message, json(payload.itemResults), leaseExpiresAtMs, now, job.id],
          )
          await conn.execute(
            `UPDATE local_automation_runs SET status = 'running', status_message = ?, updated_at_ms = ? WHERE id = ?`,
            [payload.message, now, job.run_id],
          )
          await conn.execute(
            `UPDATE local_automation_plans SET status = 'running', status_message = ?, updated_at_ms = ? WHERE id = ?`,
            [payload.message, now, job.plan_id],
          )
          return {
            accepted: true,
            status: 'running',
            leaseExpiresAt: isoTime(leaseExpiresAtMs),
            cancelRequested: false,
          }
        }

        await conn.execute(
          `UPDATE local_automation_jobs
           SET status = ?, status_message = ?, item_results_json = ?, completed_at_ms = ?, updated_at_ms = ? WHERE id = ?`,
          [payload.status, payload.message, json(payload.itemResults), now, now, job.id],
        )
        await conn.execute(
          `UPDATE local_automation_runs
           SET status = ?, status_message = ?, completed_at_ms = ?, updated_at_ms = ? WHERE id = ?`,
          [payload.status, payload.message, now, now, job.run_id],
        )
        await conn.execute(
          `UPDATE local_automation_plans
           SET status = ?, status_message = ?, updated_at_ms = ? WHERE id = ?`,
          [payload.status, payload.message, now, job.plan_id],
        )
        await appendEvent(conn, {
          entityType: 'job', entityId: job.id, eventType: 'reported', actor: `device:${payload.deviceId}`, now,
          details: { runId: numberId(job.run_id), status: payload.status, resultSummary },
        })
        return {
          accepted: true,
          status: payload.status,
          completedAt: isoTime(now),
          cancelRequested: payload.status === 'cancelled',
        }
      }))
    },
  }
}
