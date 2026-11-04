import { backupGenerationRuleSnapshot } from './generation-source-backup.mjs'
import { parseJsonObject, parseJsonStringArray } from '../utils/json.mjs'

export async function loadBackupHistoryRows(conn) {
  const [historyRows] = await conn.query(`
    SELECT
      h.id,
      h.group_id, g.name AS group_name,
      h.source_label,
      h.result_name,
      h.result_set,
      h.count_requested,
      h.allow_repeat,
      h.output_format,
      h.include_index,
      h.result,
      h.result_payload,
      h.rule_snapshot,
      h.favorite,
      DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
    FROM generation_history h
    LEFT JOIN material_groups g ON g.id = h.group_id
    WHERE h.deleted_at IS NULL
    ORDER BY h.created_at ASC, h.id ASC
  `)
  const [historyAssetRows] = await conn.query(`
    SELECT a.id, a.history_id, a.source_item_id, a.file_name, a.file_path, a.mime_type, a.file_size,
      a.thumbnail_path, a.thumbnail_mime_type, a.thumbnail_size, a.sort_order
    FROM generation_history_assets a
    INNER JOIN generation_history h ON h.id = a.history_id
    WHERE h.deleted_at IS NULL
    ORDER BY a.history_id ASC, a.source_item_id ASC, a.sort_order ASC, a.id ASC
  `)
  return { historyRows, historyAssetRows }
}

export async function loadBackupQuoteMemoryRows(conn) {
  const [quoteGroupRows] = await conn.query(
    'SELECT id, name FROM quote_groups WHERE deleted_at IS NULL ORDER BY id ASC',
  )
  const [quoteItemRows] = await conn.query(
    `SELECT
       q.id,
       q.group_id,
       q.value,
       q.tags_json,
       q.enabled,
       q.weight,
       q.pinned,
       q.click_count,
       DATE_FORMAT(q.last_clicked_at, '%Y-%m-%d %H:%i:%s') AS last_clicked_at
     FROM quote_items q
     INNER JOIN quote_groups g ON g.id = q.group_id
     WHERE q.deleted_at IS NULL AND g.deleted_at IS NULL
     ORDER BY q.group_id ASC, q.id ASC`,
  )
  const [memoryPlanRows] = await conn.query(`
    SELECT p.id, p.history_id, p.card_id, p.enabled, p.state, p.difficulty, p.stability_days, p.desired_retention,
      review_count, lapse_count,
      DATE_FORMAT(p.last_reviewed_at, '%Y-%m-%d %H:%i:%s') AS last_reviewed_at,
      DATE_FORMAT(p.due_at, '%Y-%m-%d %H:%i:%s') AS due_at,
      p.algorithm_version,
      DATE_FORMAT(p.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(p.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM memory_plans p
    INNER JOIN generation_history h ON h.id = p.history_id
    WHERE h.deleted_at IS NULL
    ORDER BY p.id ASC
  `)
  const [memoryCardRows] = await conn.query(`
    SELECT c.id, c.history_id, c.source_item_id, c.item_key, c.position, c.front, c.answer,
      c.hint, c.explanation, c.source_revision, c.source_checked_revision,
      c.source_hash, c.source_checked_hash, c.snapshot_json
    FROM memory_cards c
    INNER JOIN generation_history h ON h.id = c.history_id
    WHERE h.deleted_at IS NULL
    ORDER BY c.history_id, c.position, c.id
  `)
  const [memoryReviewRows] = await conn.query(`
    SELECT r.id, r.plan_id, r.history_id, r.stage, r.interval_minutes, r.interval_label,
      DATE_FORMAT(r.due_at, '%Y-%m-%d %H:%i:%s') AS due_at,
      r.status,
      DATE_FORMAT(r.reviewed_at, '%Y-%m-%d %H:%i:%s') AS reviewed_at,
      DATE_FORMAT(r.postponed_until, '%Y-%m-%d %H:%i:%s') AS postponed_until,
      DATE_FORMAT(r.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(r.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM memory_reviews r
    INNER JOIN generation_history h ON h.id = r.history_id
    WHERE h.deleted_at IS NULL
    ORDER BY r.id ASC
  `)
  const [memoryLogRows] = await conn.query(`
    SELECT l.id, l.request_id, l.plan_id, l.review_id, l.next_review_id, l.history_id, l.rating,
      l.elapsed_days, l.previous_state, l.previous_difficulty, l.previous_stability_days,
      l.previous_review_count, l.previous_lapse_count,
      DATE_FORMAT(l.previous_due_at, '%Y-%m-%d %H:%i:%s') AS previous_due_at,
      l.next_state, l.next_difficulty, l.next_stability_days,
      DATE_FORMAT(l.next_due_at, '%Y-%m-%d %H:%i:%s') AS next_due_at,
      l.undone,
      DATE_FORMAT(l.reviewed_at, '%Y-%m-%d %H:%i:%s') AS reviewed_at
    FROM memory_review_logs l
    INNER JOIN generation_history h ON h.id = l.history_id
    WHERE h.deleted_at IS NULL
    ORDER BY l.id ASC
  `)
  return { quoteGroupRows, quoteItemRows, memoryPlanRows, memoryCardRows, memoryReviewRows, memoryLogRows }
}

export async function createBackupHistoryQuoteMemory(historyRows, quoteMemoryRows, {
  assetMode,
  backupAsset,
  itemIdToBackupId,
  categoryBackupIdById,
  groupBackupIdById,
  smartViewBackupIdById,
  warnings,
}) {
  const quoteGroupIdToBackupId = new Map(
    quoteMemoryRows.quoteGroupRows.map((group) => [Number(group.id), `quote-group-${group.id}`]),
  )
  const quoteItemIdToBackupId = new Map(
    quoteMemoryRows.quoteItemRows.map((item) => [Number(item.id), `quote-${item.id}`]),
  )
  const quoteItemsByGroupId = new Map()
  for (const item of quoteMemoryRows.quoteItemRows) {
    const groupId = Number(item.group_id)
    const current = quoteItemsByGroupId.get(groupId) ?? []
    current.push({
      backupId: quoteItemIdToBackupId.get(Number(item.id)),
      value: item.value,
      tags: parseJsonStringArray(item.tags_json),
      enabled: Number(item.enabled) !== 0,
      weight: Number(item.weight ?? 1),
      pinned: Number(item.pinned) !== 0,
      clickCount: Number(item.click_count ?? 0),
      lastClickedAt: item.last_clicked_at ?? null,
    })
    quoteItemsByGroupId.set(groupId, current)
  }
  const quoteGroups = quoteMemoryRows.quoteGroupRows.map((group) => ({
    backupId: quoteGroupIdToBackupId.get(Number(group.id)),
    name: group.name,
    items: quoteItemsByGroupId.get(Number(group.id)) ?? [],
  }))

  const historyAssetsById = new Map(
    historyRows.historyAssetRows.map((asset) => [Number(asset.id), asset]),
  )
  const historyIdToBackupId = new Map()
  const history = []
  for (const row of historyRows.historyRows) {
    const historyId = Number(row.id)
    const backupId = `history-${historyId}`
    historyIdToBackupId.set(historyId, backupId)
    let resultItemKeys = []
    let media = null
    if (row.result_payload) {
      try {
        const payload = JSON.parse(row.result_payload)
        resultItemKeys = Array.isArray(payload?.sequence)
          ? payload.sequence
              .map((itemId) => itemIdToBackupId.get(Number(itemId)))
              .filter(Boolean)
          : []
        if (assetMode !== 'omit' && Array.isArray(payload?.sequence) && payload?.items) {
          const mediaItems = []
          const sourceKeyByItemId = new Map()
          for (const itemId of [...new Set(payload.sequence.map(Number))]) {
            const item = payload.items[String(itemId)]
            if (!item) continue
            const sourceKey = `history-${historyId}-item-${itemId}`
            sourceKeyByItemId.set(itemId, sourceKey)
            const mediaAssets = []
            for (const assetId of item.assetIds ?? []) {
              const sourceAsset = historyAssetsById.get(Number(assetId))
              if (!sourceAsset) continue
              const savedAsset = await backupAsset(sourceAsset)
              if (savedAsset) mediaAssets.push(savedAsset)
            }
            mediaItems.push({
              sourceKey,
              itemType: item.itemType || 'text',
              title: item.title ?? null,
              text: item.text ?? '',
              assets: mediaAssets,
            })
          }
          media = {
            sequence: payload.sequence
              .map((itemId) => sourceKeyByItemId.get(Number(itemId)))
              .filter(Boolean),
            items: mediaItems,
          }
        }
      } catch (error) {
        // 容量拒绝必须终止整个备份，不能降级成缺失历史媒体的成功导出。
        if (error?.code === 'BACKUP_JSON_ASSET_BUDGET_EXCEEDED') throw error
        warnings.push(`历史媒体数据无法解析：${row.source_label ?? row.group_name ?? historyId}`)
      }
    }
    history.push({
      backupId,
      groupName: row.group_name, groupBackupId: groupBackupIdById?.get(Number(row.group_id)) ?? null,
      sourceLabel: row.source_label,
      resultName: row.result_name,
      resultSet: Number(row.result_set ?? 0) !== 0,
      countRequested: Number(row.count_requested),
      allowRepeat: Number(row.allow_repeat) !== 0,
      outputFormat: row.output_format,
      includeIndex: Number(row.include_index) !== 0,
      result: row.result,
      resultItemKeys,
      media,
      favorite: Number(row.favorite ?? 0) !== 0,
      ruleSnapshot: backupGenerationRuleSnapshot(parseJsonObject(row.rule_snapshot), {
        categoryBackupIdById, groupBackupIdById, smartViewBackupIdById, itemIdToBackupId,
      }),
      createdAt: row.created_at,
    })
  }

  const planIdToBackupId = new Map(
    quoteMemoryRows.memoryPlanRows.map((plan) => [Number(plan.id), `memory-plan-${plan.id}`]),
  )
  const cardIdToBackupId = new Map(
    quoteMemoryRows.memoryCardRows.map((card) => [Number(card.id), `memory-card-${card.id}`]),
  )
  const reviewIdToBackupId = new Map(
    quoteMemoryRows.memoryReviewRows.map((review) => [Number(review.id), `memory-review-${review.id}`]),
  )
  const memoryCards = []
  for (const card of quoteMemoryRows.memoryCardRows) {
    const snapshot = parseJsonObject(card.snapshot_json)
    const snapshotItem = snapshot.item && typeof snapshot.item === 'object' ? snapshot.item : null
    const mediaAssets = []
    for (const assetId of Array.isArray(snapshotItem?.assetIds) ? snapshotItem.assetIds : []) {
      const sourceAsset = historyAssetsById.get(Number(assetId))
      if (!sourceAsset) continue
      const savedAsset = await backupAsset(sourceAsset)
      if (savedAsset) mediaAssets.push(savedAsset)
    }
    const savedCard = {
      backupId: cardIdToBackupId.get(Number(card.id)),
      historyBackupId: historyIdToBackupId.get(Number(card.history_id)),
      sourceItemBackupId: card.source_item_id === null
        ? null
        : itemIdToBackupId.get(Number(card.source_item_id)) ?? null,
      itemKey: card.item_key,
      position: Number(card.position),
      front: card.front,
      answer: card.answer,
      hint: card.hint ?? '',
      explanation: card.explanation ?? '',
      sourceRevision: card.source_revision === null ? null : Number(card.source_revision),
      sourceCheckedRevision: card.source_checked_revision === null ? null : Number(card.source_checked_revision),
      sourceHash: card.source_hash ?? null,
      sourceCheckedHash: card.source_checked_hash ?? null,
      snapshotItem: snapshotItem ? { ...snapshotItem, assetIds: undefined } : null,
      mediaAssets,
    }
    if (savedCard.historyBackupId) memoryCards.push(savedCard)
  }
  const memoryPlans = quoteMemoryRows.memoryPlanRows
    .map((plan) => ({
      backupId: planIdToBackupId.get(Number(plan.id)),
      historyBackupId: historyIdToBackupId.get(Number(plan.history_id)),
      cardBackupId: plan.card_id === null ? null : cardIdToBackupId.get(Number(plan.card_id)) ?? null,
      enabled: Number(plan.enabled) !== 0,
      state: plan.state,
      difficulty: Number(plan.difficulty),
      stabilityDays: Number(plan.stability_days),
      desiredRetention: Number(plan.desired_retention),
      reviewCount: Number(plan.review_count),
      lapseCount: Number(plan.lapse_count),
      lastReviewedAt: plan.last_reviewed_at,
      dueAt: plan.due_at,
      algorithmVersion: plan.algorithm_version,
      createdAt: plan.created_at,
      updatedAt: plan.updated_at,
    }))
    .filter((plan) => plan.historyBackupId)
  const memoryReviews = quoteMemoryRows.memoryReviewRows
    .map((review) => ({
      backupId: reviewIdToBackupId.get(Number(review.id)),
      planBackupId: planIdToBackupId.get(Number(review.plan_id)),
      historyBackupId: historyIdToBackupId.get(Number(review.history_id)),
      stage: Number(review.stage),
      intervalMinutes: Number(review.interval_minutes),
      intervalLabel: review.interval_label,
      dueAt: review.due_at,
      status: review.status,
      reviewedAt: review.reviewed_at,
      postponedUntil: review.postponed_until,
      createdAt: review.created_at,
      updatedAt: review.updated_at,
    }))
    .filter((review) => review.planBackupId && review.historyBackupId)
  const memoryReviewLogs = quoteMemoryRows.memoryLogRows
    .map((log) => ({
      requestId: log.request_id,
      planBackupId: planIdToBackupId.get(Number(log.plan_id)),
      reviewBackupId: log.review_id === null ? null : reviewIdToBackupId.get(Number(log.review_id)),
      nextReviewBackupId:
        log.next_review_id === null ? null : reviewIdToBackupId.get(Number(log.next_review_id)),
      historyBackupId: historyIdToBackupId.get(Number(log.history_id)),
      rating: log.rating,
      elapsedDays: Number(log.elapsed_days),
      previousState: log.previous_state,
      previousDifficulty: Number(log.previous_difficulty),
      previousStabilityDays: Number(log.previous_stability_days),
      previousReviewCount: Number(log.previous_review_count),
      previousLapseCount: Number(log.previous_lapse_count),
      previousDueAt: log.previous_due_at,
      nextState: log.next_state,
      nextDifficulty: Number(log.next_difficulty),
      nextStabilityDays: Number(log.next_stability_days),
      nextDueAt: log.next_due_at,
      undone: Number(log.undone) !== 0,
      reviewedAt: log.reviewed_at,
    }))
    .filter((log) => log.planBackupId && log.historyBackupId)
  return {
    quoteGroups,
    quoteGroupIdToBackupId,
    quoteItemIdToBackupId,
    history,
    historyIdToBackupId,
    memoryCards,
    memoryPlans,
    memoryReviews,
    memoryReviewLogs,
    cardIdToBackupId,
  }
}
