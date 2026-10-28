import { chunk, SQL_BATCH_SIZE } from '../utils/sql-batch.mjs'

function endpointCase(rows, value, fallback = 'NULL') {
  return {
    sql: `CASE endpoint_hash ${rows.map(() => 'WHEN ? THEN ?').join(' ')} ELSE ${fallback} END`,
    params: rows.flatMap((row) => [row.endpointHash, value(row)]),
  }
}

// 中文注释：订阅数上限不等于 SQL 往返预算；相同状态按有界批次写入，保留每个端点的投递键与错误。
export async function saveMemoryPushOutcomes(conn, outcomes) {
  for (const ok of [true, false]) {
    const rows = outcomes.filter((outcome) => outcome.ok === ok).map(({ row, state, error }) => ({
      endpointHash: row.endpoint_hash,
      deliveryKey: state.deliveryKey,
      expired: [404, 410].includes(Number(error?.statusCode)) ? 1 : 0,
      error: `${error?.message ?? 'Web Push 发送失败'}`.slice(0, 500),
    }))
    for (const batch of chunk(rows, SQL_BATCH_SIZE)) {
      const cases = endpointCase(batch, (row) => ok ? row.deliveryKey : row.expired)
      const errors = endpointCase(batch, (row) => row.error, 'last_error')
      await conn.execute(
        `UPDATE memory_push_subscriptions SET ${ok
          ? `last_delivery_key = ${cases.sql}, last_success_at = CURRENT_TIMESTAMP, failure_count = 0, last_error = ''`
          : `enabled = CASE WHEN (${cases.sql}) = 1 OR failure_count + 1 >= 4 THEN 0 ELSE enabled END,
             failure_count = failure_count + 1, last_error = ${errors.sql}`}
         WHERE endpoint_hash IN (${batch.map(() => '?').join(',')})`,
        [...cases.params, ...(ok ? [] : errors.params), ...batch.map((row) => row.endpointHash)],
      )
    }
  }
}

export async function recordFeedbackPushAttempts(conn, entries) {
  for (const batch of chunk(entries, SQL_BATCH_SIZE)) {
    await conn.execute(
      `INSERT INTO feedback_notification_deliveries
        (endpoint_hash, delivery_key, loop_uid, status, attempt_count, last_attempt_at, next_attempt_at, last_error)
       VALUES ${batch.map(() => "(?, ?, ?, 'pending', ?, CURRENT_TIMESTAMP, NULL, '')").join(',')}
       ON DUPLICATE KEY UPDATE status = 'pending', attempt_count = VALUES(attempt_count),
         last_attempt_at = CURRENT_TIMESTAMP, next_attempt_at = NULL, last_error = ''`,
      batch.flatMap(({ subscription, deliveryKey, selected, attempt }) => [subscription.endpoint_hash, deliveryKey, selected.loopId, attempt]),
    )
  }
}

export async function saveFeedbackPushOutcomes(conn, outcomes, date) {
  const rows = outcomes.map(({ subscription, deliveryKey, attempt, ok, error }) => ({
    endpointHash: subscription.endpoint_hash,
    deliveryKey,
    ok,
    expired: !ok && [404, 410].includes(Number(error?.statusCode)),
    error: ok ? '' : `${error?.message ?? 'Web Push 发送失败'}`.slice(0, 500),
    nextAttempt: ok ? null : new Date(date.getTime() + Math.min(360, 5 * 3 ** Math.max(0, attempt - 1)) * 60_000)
      .toISOString().slice(0, 19).replace('T', ' '),
  }))
  for (const batch of chunk(rows, SQL_BATCH_SIZE)) {
    const status = endpointCase(batch, (row) => row.ok ? 'delivered' : 'failed', 'status')
    const success = endpointCase(batch, (row) => row.ok ? 1 : 0, '0')
    const retry = endpointCase(batch, (row) => row.nextAttempt, 'next_attempt_at')
    const errors = endpointCase(batch, (row) => row.error, 'last_error')
    await conn.execute(
      `UPDATE feedback_notification_deliveries SET status = ${status.sql},
         delivered_at = CASE WHEN (${success.sql}) = 1 THEN CURRENT_TIMESTAMP ELSE delivered_at END,
         next_attempt_at = ${retry.sql}, last_error = ${errors.sql}
       WHERE (endpoint_hash, delivery_key) IN (${batch.map(() => '(?, ?)').join(',')})`,
      [...status.params, ...success.params, ...retry.params, ...errors.params,
        ...batch.flatMap((row) => [row.endpointHash, row.deliveryKey])],
    )
  }
  for (const batch of chunk(rows.filter((row) => row.expired), SQL_BATCH_SIZE)) {
    await conn.execute(
      `UPDATE memory_push_subscriptions SET enabled = 0, last_error = ? WHERE endpoint_hash IN (${batch.map(() => '?').join(',')})`,
      ['Web Push 订阅已失效', ...batch.map((row) => row.endpointHash)],
    )
  }
}