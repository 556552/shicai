import { Download, RefreshCw, Search, Undo2, Upload } from 'lucide-react'
import {
  formatFileSize,
  type MediaConsistencyReport,
  type OperationJournalEntry,
  type RecycleEntry,
  type ServerOpsStatus,
} from './appSupport'
import {
  NativeButton
} from '../ui/native'

export type OpsGovernancePanelProps = {
  statusOk: boolean
  busy: boolean
  browserMode: boolean
  opsStatus: ServerOpsStatus | null
  recycleBin: RecycleEntry[]
  operationJournal: OperationJournalEntry[]
  mediaConsistencyReport: MediaConsistencyReport | null
  onExportBackup: () => void | Promise<void>
  onImportBackup: () => void | Promise<void>
  onRefreshOpsStatus: () => void | Promise<void>
  onRefreshGovernance: () => void | Promise<void>
  onRunMediaConsistencyCheck: () => void | Promise<void>
  onRestoreRecycleEntry: (entry: RecycleEntry) => void | Promise<void>
  onUndoOperationEntry: (entry: OperationJournalEntry) => void | Promise<void>
}

// 中文注释：是什么：recycleTypeLabel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 recycleTypeLabel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function recycleTypeLabel(targetType: string) {
  if (targetType === 'material_group') return '素材库'
  if (targetType === 'material_item') return '素材'
  if (targetType === 'quote_group') return '语录库'
  if (targetType === 'quote_item') return '语录'
  if (targetType === 'history') return '历史'
  return targetType
}

// 中文注释：是什么：OpsGovernancePanel 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function OpsGovernancePanel({
  statusOk,
  busy,
  browserMode,
  opsStatus,
  recycleBin,
  operationJournal,
  mediaConsistencyReport,
  onExportBackup,
  onImportBackup,
  onRefreshOpsStatus,
  onRefreshGovernance,
  onRunMediaConsistencyCheck,
  onRestoreRecycleEntry,
  onUndoOperationEntry,
}: OpsGovernancePanelProps) {
  const databaseStatus = opsStatus?.database
  const diskStatus = opsStatus?.disk
  const backupStatus = opsStatus?.backup ?? null
  const displayObservations = opsStatus?.displayObservations
  const displayRiskFlags = displayObservations?.topRiskFlags ?? []
  const recentDisplayObservations = displayObservations?.recent ?? []
  return (
    <>
      <div className="backup-panel">
        <div>
          <strong>备份 / 恢复</strong>
          <span>导出或恢复全部素材库、图片素材、历史、规则和设置。</span>
        </div>
        <div className="button-row stretch">
          <NativeButton className="native-action-button" onClick={onExportBackup} disabled={!statusOk || busy}>
            <Download size={17} />
            <span>导出备份</span>
          </NativeButton>
          <NativeButton className="native-action-button" onClick={onImportBackup} disabled={!statusOk || busy}>
            <Upload size={17} />
            <span>导入恢复</span>
          </NativeButton>
        </div>
      </div>

      <div className="ops-panel">
        <div className="memory-section-head">
          <div>
            <span className="eyebrow">服务器运维</span>
            <strong>{opsStatus?.ok ? '运行正常' : '状态待检查'}</strong>
          </div>
          <div className="button-row">
            <NativeButton className="native-icon-action" title="刷新服务器状态" onClick={onRefreshOpsStatus} disabled={busy}>
              <RefreshCw size={17} />
            </NativeButton>
            <NativeButton className="native-action-button" onClick={onRefreshGovernance} disabled={busy || !statusOk}>
              <span>刷新治理</span>
            </NativeButton>
            <NativeButton className="native-action-button" onClick={onRunMediaConsistencyCheck} disabled={busy || !statusOk}>
              <span>媒体巡检</span>
            </NativeButton>
          </div>
        </div>
        {opsStatus ? (
          <>
            {opsStatus.alerts?.length ? (
              <div className="ops-alert-list">
                {opsStatus.alerts.map(
                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  (alert) => (
                  <span key={alert.code}>{alert.message}</span>
                ))}
              </div>
            ) : null}

            <div className="ops-grid">
              <div>
                <span>数据库</span>
                <strong>{databaseStatus?.ok ? '正常' : databaseStatus ? '异常' : '未读取'}</strong>
                <em>
                  {databaseStatus?.ok
                    ? `${databaseStatus.latencyMs ?? 0} ms`
                    : databaseStatus?.message ?? '等待服务器状态'}
                </em>
              </div>
              <div>
                <span>磁盘</span>
                <strong>{diskStatus?.ok ? '正常' : diskStatus ? '空间不足' : '未读取'}</strong>
                <em>
                  剩余 {formatFileSize(diskStatus?.freeBytes ?? 0)} · 已用{' '}
                  {diskStatus?.usedPercent ?? 0}%
                </em>
              </div>
              <div>
                <span>最近备份</span>
                <strong>{backupStatus?.successfulAt ?? '暂无记录'}</strong>
                <em>
                  {backupStatus
                    ? `${backupStatus.kind} · 图片 ${formatFileSize(backupStatus.assetBytes ?? 0)}`
                    : '请先执行一次备份'}
                </em>
              </div>
              <div>
                <span>日志</span>
                <strong>access.log / error.log / audit.log</strong>
                <em>请求 ID 可对应错误提示和操作审计</em>
              </div>
              <div>
                <span>图片存储</span>
                <strong>{formatFileSize(opsStatus.imageStorage?.totalBytes ?? 0)}</strong>
                <em>
                  {opsStatus.imageStorage?.ok
                    ? `${opsStatus.imageStorage.fileCount} 个去重文件`
                    : opsStatus.imageStorage?.message ?? '未读取'}
                </em>
              </div>
              <div>
                <span>媒体巡检</span>
                <strong>
                  {opsStatus.mediaConsistency?.status === 'pending'
                    ? '未执行'
                    : opsStatus.mediaConsistency?.ok
                      ? '一致'
                      : '异常'}
                </strong>
                <em>
                  缺失 {opsStatus.mediaConsistency?.missingCount ?? 0} · 孤儿{' '}
                  {opsStatus.mediaConsistency?.orphanCount ?? 0}
                </em>
              </div>
              <div>
                <span>展示质量</span>
                <strong>{displayObservations?.averageScore ?? 0} 分</strong>
                <em>
                  {displayObservations?.ok
                    ? `7 天 ${displayObservations.totalCount} 次 · 反馈 ${displayObservations.feedbackCount} 次`
                    : displayObservations?.message ?? '暂无数据'}
                </em>
              </div>
            </div>

            <div className="ops-list">
              <div className="button-row">
                <strong>数据治理</strong>
                <NativeButton className="native-action-button" onClick={onRefreshGovernance} disabled={busy}>
                  <RefreshCw size={15} />
                  <span>刷新治理</span>
                </NativeButton>
                <NativeButton className="native-action-button" onClick={onRunMediaConsistencyCheck} disabled={busy}>
                  <Search size={15} />
                  <span>媒体巡检</span>
                </NativeButton>
              </div>
              <span>回收站 {recycleBin.length} 条 · 操作日志 {operationJournal.length} 条</span>
              {mediaConsistencyReport ? (
                <span>
                  媒体巡检 {mediaConsistencyReport.status} · 缺失 {mediaConsistencyReport.missingCount} · 孤儿{' '}
                  {mediaConsistencyReport.orphanCount} · 尺寸异常 {mediaConsistencyReport.sizeMismatchCount}
                </span>
              ) : null}
              {recycleBin.slice(0, 3).map(
                /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (entry) => (
                <span key={`${entry.targetType}:${entry.targetId}`}>
                  回收：{entry.label} · {entry.deletedAt.slice(0, 16)}
                  <NativeButton className="native-action-button inline" onClick={
                    /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    () => void onRestoreRecycleEntry(entry)} disabled={busy}>恢复</NativeButton>
                </span>
              ))}
              {operationJournal.slice(0, 3).map(
                /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                (entry) => (
                <span key={entry.id}>
                  操作：{entry.action} · {entry.summary ?? entry.targetType} · {entry.createdAt.slice(0, 16)}
                  {entry.reversible && entry.status === 'active' ? (
                    <NativeButton className="native-action-button inline" onClick={
                      /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      () => void onUndoOperationEntry(entry)} disabled={busy}>撤销</NativeButton>
                  ) : null}
                </span>
              ))}
            </div>

            {displayObservations?.ok && displayObservations.totalCount ? (
              <div className="ops-list display-observation-list">
                <strong>展示问题反馈</strong>
                <span>
                  低分 {displayObservations.lowQualityCount} 次 · 展开原文{' '}
                  {displayObservations.expandCount ?? 0} 次
                </span>
                {displayRiskFlags.length ? (
                  <span>
                    风险原因：
                    {displayRiskFlags.map(
                      /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      (item) => `${item.flag} ×${item.count}`).join('，')}
                  </span>
                ) : null}
                {recentDisplayObservations.slice(0, 3).map(
                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  (entry) => (
                  <span key={`${entry.createdAt}:${entry.itemKey}:${entry.eventType}`}>
                    {entry.createdAt.slice(0, 16)} · {entry.eventType} · {entry.kind ?? 'unknown'} ·{' '}
                    {entry.preferredMode ?? 'auto'} · {entry.qualityScore} 分
                  </span>
                ))}
              </div>
            ) : null}

            {browserMode ? (
              <div className="ops-list">
                <strong>数据保护</strong>
                <div className="button-row">
                  <NativeButton className="native-action-button" onClick={onRefreshGovernance} disabled={!statusOk || busy}>
                    <RefreshCw size={17} />
                    <span>刷新治理状态</span>
                  </NativeButton>
                  <NativeButton className="native-action-button" onClick={onRunMediaConsistencyCheck} disabled={!statusOk || busy}>
                    <Search size={17} />
                    <span>媒体巡检</span>
                  </NativeButton>
                </div>
                {mediaConsistencyReport ? (
                  <span>
                    本次巡检：缺失 {mediaConsistencyReport.missingCount} · 孤儿{' '}
                    {mediaConsistencyReport.orphanCount} · 大小异常 {mediaConsistencyReport.sizeMismatchCount}
                  </span>
                ) : null}
                {operationJournal.length ? (
                  operationJournal.slice(0, 5).map(
                    /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    (entry) => (
                    <span key={entry.id}>
                      {entry.createdAt.slice(0, 16)} · {entry.summary ?? entry.action} ·{' '}
                      {entry.status === 'active' && entry.reversible ? (
                        <NativeButton
                          className="native-action-button compact"
                          onClick={
                            /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                            () => void onUndoOperationEntry(entry)}
                          disabled={busy}
                        >
                          <Undo2 size={14} />
                          <span>撤销</span>
                        </NativeButton>
                      ) : entry.status === 'undone' ? '已撤销' : '不可撤销'}
                    </span>
                  ))
                ) : (
                  <span>暂无操作记录</span>
                )}
                {recycleBin.length ? (
                  recycleBin.slice(0, 5).map(
                    /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                    (entry) => (
                    <span key={`${entry.targetType}:${entry.targetId}`}>
                      {entry.deletedAt.slice(0, 16)} · {recycleTypeLabel(entry.targetType)} ·{' '}
                      {entry.label || `#${entry.targetId}`} · {entry.summary}
                      <NativeButton
                        className="native-action-button compact"
                        onClick={
                          /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                          () => void onRestoreRecycleEntry(entry)}
                        disabled={busy}
                      >
                        <Undo2 size={14} />
                        <span>恢复</span>
                      </NativeButton>
                    </span>
                  ))
                ) : (
                  <span>回收站为空</span>
                )}
              </div>
            ) : null}

            {opsStatus.backupFiles?.length ? (
              <div className="ops-list">
                <strong>最近备份文件</strong>
                {opsStatus.backupFiles.slice(0, 5).map(
                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  (file) => (
                  <span key={file.path}>
                    {file.name} · {formatFileSize(file.sizeBytes)} ·{' '}
                    {file.hasChecksum ? '已校验' : '缺少校验'} · {file.modifiedAt.slice(0, 16)}
                  </span>
                ))}
              </div>
            ) : null}

            {opsStatus.restoreDrills?.length ? (
              <div className="ops-list">
                <strong>恢复预检查记录</strong>
                {opsStatus.restoreDrills.slice(0, 5).map(
                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  (entry) => (
                  <span key={entry}>{entry}</span>
                ))}
              </div>
            ) : null}

            {opsStatus.alertHistory?.length ? (
              <div className="ops-list">
                <strong>告警发送记录</strong>
                {opsStatus.alertHistory.slice(0, 5).map(
                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  (entry) => (
                  <span key={`${entry.time}:${entry.alerts.join(',')}`}>
                    {entry.time.slice(0, 16)} · {entry.ok ? '发送成功' : '发送失败'} ·{' '}
                    {entry.alerts.join(', ') || '无告警'}
                  </span>
                ))}
              </div>
            ) : null}

            {mediaConsistencyReport ? (
              <div className="ops-list">
                <strong>最近媒体巡检结果</strong>
                <span>
                  已检查 {mediaConsistencyReport.checkedFileCount} 个文件 · 引用{' '}
                  {mediaConsistencyReport.referencedFileCount} 个 · 缺失 {mediaConsistencyReport.missingCount} · 孤儿{' '}
                  {mediaConsistencyReport.orphanCount}
                </span>
                {mediaConsistencyReport.checkedAt ? <span>{mediaConsistencyReport.checkedAt.slice(0, 16)}</span> : null}
              </div>
            ) : null}

            {recycleBin.length ? (
              <div className="ops-list">
                <strong>最近回收站</strong>
                {recycleBin.slice(0, 5).map(
                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  (entry) => (
                  <span key={`${entry.targetType}:${entry.targetId}`}>
                    {entry.deletedAt.slice(0, 16)} · {entry.label} · {entry.summary}
                    <NativeButton className="native-action-button compact" onClick={
                      /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      () => void onRestoreRecycleEntry(entry)} disabled={busy}>
                      恢复
                    </NativeButton>
                  </span>
                ))}
              </div>
            ) : null}

            {operationJournal.length ? (
              <div className="ops-list">
                <strong>最近操作审计</strong>
                {operationJournal.slice(0, 5).map(
                  /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                  (entry) => (
                  <span key={entry.id}>
                    {entry.createdAt.slice(0, 16)} · {entry.action} · {entry.summary ?? entry.operationKey}
                    {entry.reversible && entry.status === 'active' ? (
                      <NativeButton className="native-action-button compact" onClick={
                        /* 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                        () => void onUndoOperationEntry(entry)} disabled={busy}>
                        撤销
                      </NativeButton>
                    ) : null}
                  </span>
                ))}
              </div>
            ) : null}
          </>
        ) : (
          <div className="native-empty-state">点击刷新读取服务器状态</div>
        )}
      </div>
    </>
  )
}
