import { withNamedLock } from '../utils/named-lock.mjs'
import {
  loadObjectVersionSnapshot,
  loadObjectVersions,
  parseObjectVersionSnapshot,
  restoreObjectVersionSnapshot,
} from '../runtime/object-versions.mjs'

export function createVersionsRepository(ctx) {
  const {
    actorLabel,
    appData,
    assetStoredPaths,
    clearMediaRuntimeCaches,
    loadHistorySnapshots,
    loadMaterialSnapshots,
    loadQuoteSnapshots,
    normalizeGroupDisplayConfig,
    normalizeTags,
    normalizedWeight,
    removeUnreferencedMaterialFiles,
    sourceDeviceLabel,
    syncItemTags,
    withConfiguredConn,
    writeDataVersion,
    writeOperationJournal,
  } = ctx

  return {
    async load_sync_conflict_snapshots(payload) {
      return withConfiguredConn(async (conn) => {
        const requests = payload.entries ?? []
        const idsByTarget = {
          material: requests.filter((entry) => entry.target === 'material').map((entry) => entry.id),
          quote: requests.filter((entry) => entry.target === 'quote').map((entry) => entry.id),
          history: requests.filter((entry) => entry.target === 'history').map((entry) => entry.id),
        }
        const [materials, quotes, history] = await Promise.all([
          loadMaterialSnapshots(conn, idsByTarget.material),
          loadQuoteSnapshots(conn, idsByTarget.quote),
          loadHistorySnapshots(conn, idsByTarget.history),
        ])
        const snapshots = {
          material: new Map(materials.map((snapshot) => [snapshot.id, snapshot])),
          quote: new Map(quotes.map((snapshot) => [snapshot.id, snapshot])),
          history: new Map(history.map((snapshot) => [snapshot.id, snapshot])),
        }
        return requests.map((entry) => ({
          entityKey: entry.entityKey,
          target: entry.target,
          snapshot: snapshots[entry.target].get(entry.id) ?? null,
        }))
      })
    },

    async load_object_versions(payload) {
      return withConfiguredConn((conn) => loadObjectVersions(conn, payload))
    },

    async restore_object_version(payload, req) {
      const versionId = Number(payload.versionId)
      return withConfiguredConn((conn) => withNamedLock(conn, 'rts-material-group-hierarchy', 15, async () => {
        const [rows] = await conn.execute(
          `SELECT id, target_type, target_id, target_key, target_label, before_json
           FROM data_versions WHERE id = ? LIMIT 1`,
          [versionId],
        )
        const version = rows[0]
        if (!version) throw new Error('版本记录不存在')
        const snapshot = parseObjectVersionSnapshot(version.before_json)
        const actor = actorLabel(req, payload)
        let restored
        await conn.beginTransaction()
        try {
          if (version.target_type === 'quote_item') {
            await conn.execute('SELECT id FROM quote_items WHERE id = ? FOR UPDATE', [version.target_id])
          }
          const current = await loadObjectVersionSnapshot(
            conn,
            version.target_type,
            version.target_id,
            version.target_key,
          )
          restored = await restoreObjectVersionSnapshot(conn, version, snapshot, {
            normalizeGroupDisplayConfig,
            normalizeTags,
            normalizedWeight,
            syncItemTags,
          })
          if (!restored.after) throw new Error('恢复后未找到目标对象')
          await writeDataVersion(
            conn,
            restored.targetType,
            restored.targetId,
            'restore_object_version',
            current,
            restored.after,
            null,
            actor,
            {
              sourceDevice: sourceDeviceLabel(req, payload),
              targetKey: restored.targetKey,
              targetLabel: version.target_label,
            },
          )
          await writeOperationJournal(conn, {
            action: 'restore_object_version',
            targetType: restored.targetType,
            actorLabel: actor,
            reversible: false,
            summary: `恢复对象版本：${version.target_label || `${restored.targetType}#${restored.targetKey}`}`,
            payload: { versionId, targetKey: restored.targetKey },
            before: current,
            after: restored.after,
          })
          await conn.commit()
        } catch (error) {
          await conn.rollback()
          throw error
        }
        if (restored.removedAssets.length) {
          await removeUnreferencedMaterialFiles(conn, restored.removedAssets.flatMap(assetStoredPaths)).catch(() => {})
          clearMediaRuntimeCaches('material')
        }
        return {
          message: '对象版本已恢复',
          data: await appData(payload.groupId ?? restored.after.groupId ?? null),
        }
      }))
    },
  }
}
