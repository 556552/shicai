import { saveHistoryResultPayload } from './history-sequence.mjs'
import { normalizeDesiredRetention } from '../db/settings.mjs'
import { optionalLabel, uniqueGroupName } from '../utils/names.mjs'
import { allowedValue, normalizedBackupDateTime } from '../utils/validation.mjs'
import { assetStoredPaths, saveMaterialAsset } from '../media/assets.mjs'
import { normalizedWeight, remapRuleSnapshotGroupIds } from './backup-data-helpers.mjs'
import { MEMORY_ALGORITHM_VERSION } from './schema.mjs'
import { optionalTitle } from './material-helpers.mjs'
import { createHistoryMediaSnapshot, historyAssetInsertValues } from './history-helpers.mjs'
import { tagsJsonFromBackup } from './tags.mjs'
import { backfillMemoryPlans, memoryCardCandidatesFromHistory, memoryIntervalLabel } from './memory-helpers.mjs'
import { SQL_BATCH_SIZE, chunk, loadAutoIncrementStep } from '../utils/sql-batch.mjs'
import { assertQuoteValueFits } from '../utils/quote-values.mjs'

export async function restoreBackupHistory(conn, backup, {
  categoryKeyToId,
  groupNameToId,
  smartViewKeyToId,
  itemKeyToId,
  requireBackupAssetBuffer,
  restoreFallbackDateTime,
  restoredSettings,
  writtenPaths,
}) {
  const historyKeyToId = new Map()
  const quoteGroupKeyToId = new Map()
  const quoteItemKeyToId = new Map()
  const quoteItemKeyToGroupId = new Map()
  const historyCandidatesByKey = new Map()
  const history = Array.isArray(backup.history) ? backup.history : []
  for (const [historyIndex, entry] of history.entries()) {
    if (!`${entry.result ?? ''}`.trim()) continue
    const [historyResult] = await conn.execute(
      `
      INSERT INTO generation_history
        (group_id, source_label, result_name, result_set, count_requested, allow_repeat, output_format, include_index, result, rule_snapshot, favorite, created_at)
      VALUES
        (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        groupNameToId.get(entry.groupBackupId ?? entry.groupName) ?? null,
        optionalLabel(entry.sourceLabel),
        optionalLabel(entry.resultName),
        entry.resultSet ? 1 : 0,
        Number(entry.countRequested) || 0,
        entry.allowRepeat ? 1 : 0,
        entry.outputFormat || 'lines',
        entry.includeIndex ? 1 : 0,
        entry.result,
        entry.ruleSnapshot
          ? JSON.stringify(remapRuleSnapshotGroupIds(entry.ruleSnapshot, groupNameToId, { categoryKeyToId, smartViewKeyToId, itemKeyToId }))
          : null,
        entry.favorite ? 1 : 0,
        normalizedBackupDateTime(entry.createdAt)
          ?? new Date().toISOString().slice(0, 19).replace('T', ' '),
      ],
    )
    const historyId = Number(historyResult.insertId)
    const historyBackupId = `${entry.backupId ?? `history-${historyIndex}`}`.trim()
    historyKeyToId.set(historyBackupId, historyId)

    let resultPayload = null
    if (entry.media && Array.isArray(entry.media.sequence) && Array.isArray(entry.media.items)) {
      const sourceIdByKey = new Map()
      const payloadItems = {}
      for (const [mediaIndex, mediaItem] of entry.media.items.entries()) {
        const sourceKey = `${mediaItem.sourceKey ?? `media-${mediaIndex}`}`.trim()
        const sourceItemId = historyId * 100000 + mediaIndex + 1
        sourceIdByKey.set(sourceKey, sourceItemId)
        const assetIds = []
        for (const [assetIndex, asset] of (mediaItem.assets ?? []).entries()) {
          const restoredAsset = await requireBackupAssetBuffer(asset)
          const savedAsset = await saveMaterialAsset(
            sourceItemId,
            restoredAsset.image,
            Number.isFinite(Number(asset.sortOrder)) ? Number(asset.sortOrder) : assetIndex,
          )
          writtenPaths.push(...assetStoredPaths(savedAsset))
          const [assetResult] = await conn.execute(
            `INSERT INTO generation_history_assets
              (history_id, source_item_id, file_name, file_path, mime_type, file_size,
               thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            historyAssetInsertValues(historyId, sourceItemId, savedAsset),
          )
          assetIds.push(Number(assetResult.insertId))
        }
        payloadItems[sourceItemId] = {
          itemId: sourceItemId,
          itemType: mediaItem.itemType || 'text',
          title: optionalTitle(mediaItem.title),
          text: `${mediaItem.text ?? ''}`,
          assetIds,
        }
      }
      resultPayload = JSON.stringify({
        version: 2,
        sequence: entry.media.sequence
          .map((sourceKey) => sourceIdByKey.get(`${sourceKey ?? ''}`.trim()))
          .filter(Boolean),
        items: payloadItems,
      })
    } else {
      const resultItemKeys = Array.isArray(entry.resultItemKeys) ? entry.resultItemKeys : []
      const resultItemIds = resultItemKeys
        .map((key) => itemKeyToId.get(`${key ?? ''}`.trim()))
        .filter(Boolean)
      if (resultItemIds.length && resultItemIds.length === resultItemKeys.length) {
        resultPayload = await createHistoryMediaSnapshot(conn, historyId, resultItemIds)
      }
    }
    if (resultPayload) {
      await saveHistoryResultPayload(conn, historyId, resultPayload)
    }
    historyCandidatesByKey.set(historyBackupId, memoryCardCandidatesFromHistory({
      result_name: entry.resultName,
      source_label: entry.sourceLabel,
      group_name: entry.groupName,
      count_requested: entry.countRequested,
      result: entry.result,
      result_payload: resultPayload,
    }))
  }

  const quoteGroups = Array.isArray(backup.quoteGroups) && backup.quoteGroups.length
    ? backup.quoteGroups
    : [{ name: '默认语录库', items: [] }]
  const autoIncrementStep = await loadAutoIncrementStep(conn)
  const quoteNames = new Set()
  const preparedQuoteGroups = quoteGroups.map((group, index) => ({
    backupKey: `${group.backupId ?? `quote-group-${index + 1}`}`.trim(),
    name: uniqueGroupName(group.name || '默认语录库', quoteNames),
    items: Array.isArray(group.items) ? group.items : [],
    restoredId: null,
  }))
  for (const groupBatch of chunk(preparedQuoteGroups, SQL_BATCH_SIZE)) {
    const [groupResult] = await conn.query('INSERT INTO quote_groups (name) VALUES ?', [
      groupBatch.map((group) => [group.name]),
    ])
    const firstGroupId = Number(groupResult.insertId ?? 0)
    const affectedGroups = Number(groupResult.affectedRows ?? 0)
    if (!firstGroupId || affectedGroups !== groupBatch.length) throw new Error('无法确认备份语录库的恢复结果')
    groupBatch.forEach((group, index) => {
      group.restoredId = firstGroupId + index * autoIncrementStep
      quoteGroupKeyToId.set(group.backupKey, group.restoredId)
    })
  }
  const preparedQuoteItems = []
  for (const group of preparedQuoteGroups) {
    for (const [itemIndex, item] of group.items.entries()) {
      const value = `${item.value ?? ''}`
      if (!value.trim()) continue
      assertQuoteValueFits(value)
      preparedQuoteItems.push({
        backupKey: `${item.backupId ?? `${group.backupKey}-item-${itemIndex + 1}`}`.trim(),
        groupId: group.restoredId,
        values: [
          group.restoredId,
          value,
          tagsJsonFromBackup(item.tags, value),
          item.enabled === false ? 0 : 1,
          normalizedWeight(item.weight ?? 1),
          item.pinned ? 1 : 0,
          Math.max(0, Math.floor(Number(item.clickCount ?? 0) || 0)),
          normalizedBackupDateTime(item.lastClickedAt),
        ],
      })
    }
  }
  for (const itemBatch of chunk(preparedQuoteItems, SQL_BATCH_SIZE)) {
    const [itemResult] = await conn.query(
      `INSERT INTO quote_items
        (group_id, value, tags_json, enabled, weight, pinned, click_count, last_clicked_at)
       VALUES ?`,
      [itemBatch.map((item) => item.values)],
    )
    const firstItemId = Number(itemResult.insertId ?? 0)
    const affectedItems = Number(itemResult.affectedRows ?? 0)
    if (!firstItemId || affectedItems !== itemBatch.length) throw new Error('无法确认备份语录的恢复结果')
    itemBatch.forEach((item, index) => {
      const restoredId = firstItemId + index * autoIncrementStep
      quoteItemKeyToId.set(item.backupKey, restoredId)
      quoteItemKeyToGroupId.set(item.backupKey, item.groupId)
    })
  }

  const memoryCards = Array.isArray(backup.memoryCards) ? backup.memoryCards : []
  const memoryPlans = Array.isArray(backup.memoryPlans) ? backup.memoryPlans : []
  const memoryReviews = Array.isArray(backup.memoryReviews) ? backup.memoryReviews : []
  const memoryReviewLogs = Array.isArray(backup.memoryReviewLogs)
    ? backup.memoryReviewLogs
    : []
  const planKeyToId = new Map()
  const cardKeyToId = new Map()
  const reviewKeyToId = new Map()
  for (const card of memoryCards) {
    const historyKey = `${card.historyBackupId ?? ''}`.trim()
    const historyId = historyKeyToId.get(historyKey)
    if (!historyId) continue
    const position = Math.max(0, Number(card.position) || 0)
    const candidate = historyCandidatesByKey.get(historyKey)?.find((item) => item.position === position)
    if (!candidate) continue
    const sourceItemId = card.sourceItemBackupId
      ? itemKeyToId.get(`${card.sourceItemBackupId}`.trim()) ?? candidate.sourceItemId
      : candidate.sourceItemId
    let snapshot = candidate.snapshot
    if (card.snapshotItem && typeof card.snapshotItem === 'object') {
      const snapshotSourceItemId = Number(sourceItemId)
        || Number(card.snapshotItem.itemId)
        || historyId * 100000 + position + 1
      const assetIds = []
      for (const [assetIndex, asset] of (Array.isArray(card.mediaAssets) ? card.mediaAssets : []).entries()) {
        const restoredAsset = await requireBackupAssetBuffer(asset)
        const savedAsset = await saveMaterialAsset(
          snapshotSourceItemId,
          restoredAsset.image,
          Number.isFinite(Number(asset.sortOrder)) ? Number(asset.sortOrder) : assetIndex,
        )
        writtenPaths.push(...assetStoredPaths(savedAsset))
        const [assetResult] = await conn.execute(
          `INSERT INTO generation_history_assets
            (history_id, source_item_id, file_name, file_path, mime_type, file_size,
             thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          historyAssetInsertValues(historyId, snapshotSourceItemId, savedAsset),
        )
        assetIds.push(Number(assetResult.insertId))
      }
      snapshot = {
        version: 1,
        position,
        item: {
          ...card.snapshotItem,
          itemId: snapshotSourceItemId,
          assetIds,
        },
      }
    }
    const [cardResult] = await conn.execute(
      `INSERT INTO memory_cards
        (history_id, source_item_id, item_key, position, front, answer, hint, explanation,
         snapshot_json, source_revision, source_checked_revision, source_hash, source_checked_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        historyId,
        sourceItemId,
        `${card.itemKey ?? candidate.itemKey}`.slice(0, 80),
        position,
        `${card.front ?? candidate.front}`.trim(),
        `${card.answer ?? candidate.answer}`.trim(),
        `${card.hint ?? ''}`.trim() || null,
        `${card.explanation ?? ''}`.trim() || null,
        JSON.stringify(snapshot),
        card.sourceRevision ?? candidate.sourceRevision ?? null,
        card.sourceCheckedRevision ?? card.sourceRevision ?? candidate.sourceRevision ?? null,
        card.sourceHash ?? candidate.sourceHash ?? null,
        card.sourceCheckedHash ?? card.sourceHash ?? candidate.sourceHash ?? null,
      ],
    )
    cardKeyToId.set(`${card.backupId ?? ''}`.trim(), Number(cardResult.insertId))
  }
  for (const plan of memoryPlans) {
    const historyId = historyKeyToId.get(`${plan.historyBackupId ?? ''}`.trim())
    if (!historyId) continue
    const cardId = plan.cardBackupId
      ? cardKeyToId.get(`${plan.cardBackupId}`.trim()) ?? null
      : null
    const [planResult] = await conn.execute(
      `INSERT INTO memory_plans
        (history_id, card_id, enabled, state, difficulty, stability_days, desired_retention,
         review_count, lapse_count, last_reviewed_at, due_at, algorithm_version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        historyId,
        cardId,
        plan.enabled === false ? 0 : 1,
        allowedValue(plan.state, ['learning', 'relearning', 'review'], 'learning'),
        Number(plan.difficulty) || 5,
        Number(plan.stabilityDays) || 1,
        normalizeDesiredRetention(plan.desiredRetention),
        Number(plan.reviewCount) || 0,
        Number(plan.lapseCount) || 0,
        normalizedBackupDateTime(plan.lastReviewedAt),
        normalizedBackupDateTime(plan.dueAt),
        plan.algorithmVersion || MEMORY_ALGORITHM_VERSION,
        normalizedBackupDateTime(plan.createdAt) ?? restoreFallbackDateTime,
        normalizedBackupDateTime(plan.updatedAt) ?? restoreFallbackDateTime,
      ],
    )
    planKeyToId.set(`${plan.backupId ?? ''}`.trim(), Number(planResult.insertId))
  }
  for (const review of memoryReviews) {
    const planId = planKeyToId.get(`${review.planBackupId ?? ''}`.trim())
    const historyId = historyKeyToId.get(`${review.historyBackupId ?? ''}`.trim())
    if (!planId || !historyId) continue
    const [reviewResult] = await conn.execute(
      `INSERT INTO memory_reviews
        (plan_id, history_id, stage, interval_minutes, interval_label, due_at, status,
         reviewed_at, postponed_until, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        planId,
        historyId,
        Number(review.stage) || 1,
        Number(review.intervalMinutes) || 10,
        review.intervalLabel || memoryIntervalLabel(Number(review.intervalMinutes) || 10),
        normalizedBackupDateTime(review.dueAt) ?? restoreFallbackDateTime,
        allowedValue(review.status, ['pending', 'postponed', 'reviewed', 'skipped', 'superseded'], 'pending'),
        normalizedBackupDateTime(review.reviewedAt),
        normalizedBackupDateTime(review.postponedUntil),
        normalizedBackupDateTime(review.createdAt) ?? normalizedBackupDateTime(review.dueAt) ?? restoreFallbackDateTime,
        normalizedBackupDateTime(review.updatedAt) ?? normalizedBackupDateTime(review.dueAt) ?? restoreFallbackDateTime,
      ],
    )
    reviewKeyToId.set(`${review.backupId ?? ''}`.trim(), Number(reviewResult.insertId))
  }
  for (const log of memoryReviewLogs) {
    const planId = planKeyToId.get(`${log.planBackupId ?? ''}`.trim())
    const historyId = historyKeyToId.get(`${log.historyBackupId ?? ''}`.trim())
    if (!planId || !historyId || !log.requestId) continue
    await conn.execute(
      `INSERT INTO memory_review_logs
        (request_id, plan_id, review_id, next_review_id, history_id, rating, elapsed_days,
         previous_state, previous_difficulty, previous_stability_days, previous_review_count,
         previous_lapse_count, previous_due_at, next_state, next_difficulty,
         next_stability_days, next_due_at, undone, reviewed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        log.requestId,
        planId,
        log.reviewBackupId
          ? reviewKeyToId.get(`${log.reviewBackupId}`.trim()) ?? null
          : null,
        log.nextReviewBackupId
          ? reviewKeyToId.get(`${log.nextReviewBackupId}`.trim()) ?? null
          : null,
        historyId,
        allowedValue(log.rating, ['again', 'hard', 'good', 'easy'], 'again'),
        Number(log.elapsedDays) || 0,
        allowedValue(log.previousState, ['learning', 'relearning', 'review'], 'learning'),
        Number(log.previousDifficulty) || 5,
        Number(log.previousStabilityDays) || 1,
        Number(log.previousReviewCount) || 0,
        Number(log.previousLapseCount) || 0,
        normalizedBackupDateTime(log.previousDueAt),
        allowedValue(log.nextState, ['learning', 'relearning', 'review'], 'learning'),
        Number(log.nextDifficulty) || 5,
        Number(log.nextStabilityDays) || 1,
        normalizedBackupDateTime(log.nextDueAt) ?? restoreFallbackDateTime,
        log.undone ? 1 : 0,
        normalizedBackupDateTime(log.reviewedAt) ?? restoreFallbackDateTime,
      ],
    )
  }
  if (!memoryPlans.length && Number(backup.version ?? 1) < 3 && restoredSettings.memoryEnabled) {
    await backfillMemoryPlans(conn)
  }
  return { historyKeyToId, quoteGroupKeyToId, quoteItemKeyToId, quoteItemKeyToGroupId, cardKeyToId }
}
