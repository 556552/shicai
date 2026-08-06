import { httpError } from '../utils/errors.mjs'

function maintenanceError(message, statusCode) {
  const error = httpError(message, statusCode)
  error.code = 'MAINTENANCE_IN_PROGRESS'
  return error
}

export function createMaintenanceBarrier() {
  let activeShared = 0
  let exclusiveActive = false
  let exclusivePending = false
  const drainWaiters = []

  const releaseShared = () => {
    activeShared -= 1
    if (activeShared !== 0) return
    for (const resolve of drainWaiters.splice(0)) resolve()
  }

  return {
    status() {
      return { activeShared, exclusiveActive, exclusivePending }
    },

    async runShared(task, options = {}) {
      if (exclusiveActive || exclusivePending) {
        if (options.skipIfBusy) return undefined
        throw maintenanceError('系统正在执行数据恢复，请稍后重试', 503)
      }
      activeShared += 1
      try {
        return await task()
      } finally {
        releaseShared()
      }
    },

    async runExclusive(task) {
      if (exclusiveActive || exclusivePending) {
        throw maintenanceError('已有数据恢复正在执行', 409)
      }
      exclusivePending = true
      try {
        if (activeShared > 0) await new Promise((resolve) => drainWaiters.push(resolve))
        exclusiveActive = true
        return await task()
      } finally {
        exclusiveActive = false
        exclusivePending = false
      }
    },
  }
}

export const maintenanceBarrier = createMaintenanceBarrier()
