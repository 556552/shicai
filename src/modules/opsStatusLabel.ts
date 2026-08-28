import type { ServerOpsStatus } from './appSupport'

export function opsStatusSummaryLabel(opsStatus: ServerOpsStatus | null | undefined) {
  if (!opsStatus) return '正在检查'
  if (opsStatus.ok) return '运维正常'
  if (opsStatus.database && !opsStatus.database.ok) return '数据库异常'
  if (opsStatus.memory && !opsStatus.memory.ok) return '内存告警'
  if (opsStatus.disk && !opsStatus.disk.ok) return '磁盘告警'
  if (opsStatus.migration && !opsStatus.migration.ok) return '迁移异常'
  if (opsStatus.importQueue && !opsStatus.importQueue.ok) return '导入队列告警'
  if (opsStatus.alerts?.length) return '有告警'
  return '需要关注'
}
