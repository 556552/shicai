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
    async load_object_versions(payload) {
      return withConfiguredConn((conn) => loadObjectVersions(conn, payload))
    },

    async restore_object_version(payload, req) {
      const versionId = Number(payload.versionId)
      return withConfiguredConn(async (conn) => {
        const [rows] = await conn.execute(
          `SELECT id, target_type, target_id, target_key, target_label, before_json
           FROM data_versions WHERE id = ? LIMIT 1`,
          [versionId],
        )
        const version = rows[0]
        if (!version) throw new Error('版本记录不存在')
        const snapshot = parseObjectVersionSnapshot(version.before_json)
        const current = await loadObjectVersionSnapshot(
          conn,
          version.target_type,
          version.target_id,
          version.target_key,
        )
        const actor = actorLabel(req, payload)
        let restored
        await conn.beginTransaction()
        try {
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
      })
    },
  }
}
