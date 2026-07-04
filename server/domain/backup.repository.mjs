export function createBackupRepository(ctx) {
  const {
    actorLabel,
    appData,
    createBackupData,
    restoreBackupData,
    withConfiguredConn,
    writeBackupStatus,
    writeRestoreOperationJournal,
  } = ctx

  const backupCommands = {
    // 中文注释：是什么：create_backup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 create_backup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async create_backup() {
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const backup = await createBackupData(conn)
        await writeBackupStatus({
          kind: 'json',
          successfulAt: new Date().toISOString(),
          assetBytes: backup.assetBytes ?? 0,
          warningCount: backup.warnings?.length ?? 0,
        })
        return backup
      })
    },

    // 中文注释：是什么：restore_backup 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 restore_backup 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async restore_backup(payload, req) {
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        const backup = payload?.backup
        if (!backup || typeof backup !== 'object' || Array.isArray(backup)) {
          throw new Error('备份文件格式不正确')
        }
        const defaultGroupId = await restoreBackupData(conn, backup)
        await writeRestoreOperationJournal(conn, { actorLabel: actor, backup, source: 'json' })
        return {
          message: '备份已恢复',
          data: await appData(defaultGroupId),
        }
      })
    },
  }

  return {
    ...backupCommands,
  }
}
