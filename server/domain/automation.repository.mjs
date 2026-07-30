import {
  enqueueAutomationTask,
  initializeAutomationState,
  loadAutomationState,
  updateAutomationTask,
} from '../runtime/automation-scheduler.mjs'
import { loadObjectVersionSnapshot } from '../runtime/object-versions.mjs'

export function createAutomationRepository(ctx) {
  const {
    actorLabel,
    sourceDeviceLabel,
    withConfiguredConn,
    writeDataVersion,
  } = ctx
  return {
    async load_automation_state() {
      return loadAutomationState()
    },

    async save_automation_state(payload, req) {
      const beforeState = await loadAutomationState()
      // 初始化会补齐缺失任务，先读取数据库快照，避免补齐后丢失“变更前”状态。
      const beforeSnapshots = await withConfiguredConn(async (conn) => Object.fromEntries(
        await Promise.all(Object.keys(beforeState.tasks ?? {}).map(async (kind) => [
          kind,
          await loadObjectVersionSnapshot(conn, 'automation_task', 0, kind),
        ])),
      ))
      const result = await initializeAutomationState(payload.state)
      await withConfiguredConn(async (conn) => {
        for (const kind of Object.keys(result.tasks ?? {})) {
          const before = beforeSnapshots[kind] ?? null
          const after = await loadObjectVersionSnapshot(conn, 'automation_task', 0, kind)
          if (JSON.stringify(before) === JSON.stringify(after)) continue
          await writeDataVersion(conn, 'automation_task', 0, 'save_automation_state', before, after, null, actorLabel(req, payload), {
            sourceDevice: sourceDeviceLabel(req, payload),
            targetKey: kind,
            targetLabel: kind,
          })
        }
      })
      return result
    },

    async update_automation_task(payload, req) {
      const before = await withConfiguredConn((conn) =>
        loadObjectVersionSnapshot(conn, 'automation_task', 0, payload.kind))
      const result = await updateAutomationTask(payload.kind, payload.patch)
      await withConfiguredConn(async (conn) => {
        const after = await loadObjectVersionSnapshot(conn, 'automation_task', 0, payload.kind)
        await writeDataVersion(conn, 'automation_task', 0, 'update_automation_task', before, after, null, actorLabel(req, payload), {
          sourceDevice: sourceDeviceLabel(req, payload),
          targetKey: payload.kind,
          targetLabel: payload.kind,
        })
      })
      return result
    },

    async run_automation_task(payload) {
      return enqueueAutomationTask(payload.kind)
    },
  }
}
