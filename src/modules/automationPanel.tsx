import { CalendarClock, Play } from 'lucide-react'
import type { MaterialGroup } from './appSupport'
import {
  AUTOMATION_TASK_META,
  AUTOMATION_TASK_ORDER,
  isEventAutomationTask,
  type AutomationTaskConfig,
  type AutomationTaskKind,
  type AutomationTaskPatch,
} from './automationTypes'
import { NativeButton, NativeSelectField, NativeSwitch, NativeTextArea, NativeTextField } from '../ui/native'

export type AutomationPanelProps = {
  busy: boolean
  statusOk: boolean
  tasks: Record<AutomationTaskKind, AutomationTaskConfig>
  groups: MaterialGroup[]
  memoryDueCount: number
  onUpdateTask: (kind: AutomationTaskKind, patch: AutomationTaskPatch) => void
  onRunTask: (kind: AutomationTaskKind) => void | Promise<boolean>
}

function formatAutomationTime(value: string | null) {
  if (!value) return '未计划'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '未计划'
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function statusLabel(task: AutomationTaskConfig) {
  if (task.lastStatus === 'queued') return '已排队'
  if (task.lastStatus === 'running') return '执行中'
  if (task.lastStatus === 'retrying') return '等待重试'
  if (task.lastStatus === 'success') return '成功'
  if (task.lastStatus === 'error') return '失败'
  return '未执行'
}

function intervalLabel(task: AutomationTaskConfig) {
  if (isEventAutomationTask(task.kind)) return '事件触发'
  if (task.intervalMinutes >= 1440) return `${Math.round(task.intervalMinutes / 1440)} 天`
  if (task.intervalMinutes >= 60) return `${Math.round(task.intervalMinutes / 60)} 小时`
  return `${task.intervalMinutes} 分钟`
}

function runTriggerLabel(value: string) {
  if (value === 'manual') return '手动'
  if (value === 'event') return '事件'
  if (value === 'retry') return '重试'
  return '定时'
}

// 中文注释：自动化面板只维护调度参数，任务执行、租约、日志与重试都由服务端持久化调度器负责。
export function AutomationPanel({
  busy,
  statusOk,
  tasks,
  groups,
  memoryDueCount,
  onUpdateTask,
  onRunTask,
}: AutomationPanelProps) {
  return (
    <section className="system-settings-card automation-center">
      <div className="system-settings-card-head automation-center-head">
        <span className="eyebrow">自动化</span>
        <strong>自动化中心</strong>
        <small>服务端持续调度生成、备份、清理、巡检、复习提醒和导入后规则；关闭页面后继续运行，服务重启后自动恢复。</small>
      </div>

      <div className="automation-task-list">
        {AUTOMATION_TASK_ORDER.map((kind) => {
          const task = tasks[kind]
          const meta = AUTOMATION_TASK_META[kind]
          const eventDriven = isEventAutomationTask(kind)
          const groupValue = task.directoryTargetGroupId ? String(task.directoryTargetGroupId) : ''
          return (
            <div className="automation-task-row" key={kind}>
              <div className="automation-task-main">
                <NativeSwitch
                  checked={task.enabled}
                  disabled={busy || !statusOk}
                  label={meta.title}
                  onChange={(event) => onUpdateTask(kind, { enabled: event.target.checked })}
                />
                <small>{meta.description}</small>
                <span className={`automation-task-status ${task.lastStatus}`}>
                  {statusLabel(task)} · {task.lastMessage || (eventDriven ? '等待事件触发' : `每 ${intervalLabel(task)}`)}
                </span>
              </div>

              <div className="automation-task-controls">
                {!eventDriven ? (
                  <label>
                    <span>间隔（分钟）</span>
                    <NativeTextField
                      type="number"
                      min={1}
                      max={43200}
                      value={task.intervalMinutes}
                      onChange={(event) => onUpdateTask(kind, { intervalMinutes: Number(event.target.value) })}
                    />
                  </label>
                ) : null}

                {kind === 'generate' ? (
                  <>
                    <label>
                      <span>生成数量</span>
                      <NativeTextField
                        type="number"
                        min={1}
                        max={10000}
                        value={task.generationCount ?? 1}
                        onChange={(event) => onUpdateTask(kind, { generationCount: Number(event.target.value) })}
                      />
                    </label>
                    <NativeSelectField
                      label="生成素材库"
                      options={[
                        { label: '默认素材库', value: '' },
                        ...groups.map((group) => ({ label: group.name, value: String(group.id) })),
                      ]}
                      value={task.generationTargetGroupId ? String(task.generationTargetGroupId) : ''}
                      onChange={(value) => onUpdateTask(kind, { generationTargetGroupId: value ? Number(value) : null })}
                    />
                    <NativeSwitch
                      checked={Boolean(task.generationAllowRepeat)}
                      label="允许重复"
                      onChange={(event) => onUpdateTask(kind, { generationAllowRepeat: event.target.checked })}
                    />
                    <label className="wide">
                      <span>自定义字段条件</span>
                      <NativeTextField
                        value={task.generationCustomFieldFilterText ?? ''}
                        placeholder="难度=困难, 耗时<=30"
                        onChange={(event) => onUpdateTask(kind, { generationCustomFieldFilterText: event.target.value })}
                      />
                    </label>
                  </>
                ) : null}

                {kind === 'backup' ? (
                  <label>
                    <span>保留份数</span>
                    <NativeTextField
                      type="number"
                      min={1}
                      max={100}
                      value={task.backupRetentionCount ?? 10}
                      onChange={(event) => onUpdateTask(kind, { backupRetentionCount: Number(event.target.value) })}
                    />
                  </label>
                ) : null}

                {kind === 'history_cleanup' ? (
                  <label>
                    <span>保留天数</span>
                    <NativeTextField
                      type="number"
                      min={1}
                      max={3650}
                      value={task.historyRetentionDays ?? 90}
                      onChange={(event) => onUpdateTask(kind, { historyRetentionDays: Number(event.target.value) })}
                    />
                  </label>
                ) : null}

                {kind === 'directory_import' ? (
                  <>
                    <label className="wide">
                      <span>监听目录</span>
                      <NativeTextField
                        placeholder="/path/to/import-folder"
                        value={task.directoryPath ?? ''}
                        onChange={(event) => onUpdateTask(kind, { directoryPath: event.target.value })}
                      />
                    </label>
                    <NativeSelectField
                      label="目标素材库"
                      options={[
                        { label: '当前素材库', value: '' },
                        ...groups.map((group) => ({ label: group.name, value: String(group.id) })),
                      ]}
                      value={groupValue}
                      onChange={(value) => onUpdateTask(kind, { directoryTargetGroupId: value ? Number(value) : null })}
                    />
                    <label>
                      <span>稳定等待（秒）</span>
                      <NativeTextField
                        type="number"
                        min={1}
                        max={3600}
                        value={task.directoryStableSeconds ?? 10}
                        onChange={(event) => onUpdateTask(kind, { directoryStableSeconds: Number(event.target.value) })}
                      />
                    </label>
                    <label className="wide">
                      <span>成功归档目录</span>
                      <NativeTextField
                        placeholder="留空使用监听目录/.archive"
                        value={task.directoryArchivePath ?? ''}
                        onChange={(event) => onUpdateTask(kind, { directoryArchivePath: event.target.value })}
                      />
                    </label>
                    <label className="wide">
                      <span>失败文件目录</span>
                      <NativeTextField
                        placeholder="留空使用监听目录/.error"
                        value={task.directoryErrorPath ?? ''}
                        onChange={(event) => onUpdateTask(kind, { directoryErrorPath: event.target.value })}
                      />
                    </label>
                    <label className="wide">
                      <span>分配规则（JSON，按顺序首条命中）</span>
                      <NativeTextArea
                        rows={5}
                        placeholder={'[{"name":"合同","field":"path","matchMode":"contains","pattern":"/contracts/","targetGroupId":1,"tags":["合同"]}]'}
                        value={task.directoryRulesJson ?? ''}
                        onChange={(event) => onUpdateTask(kind, { directoryRulesJson: event.target.value })}
                      />
                    </label>
                  </>
                ) : null}

                {kind === 'memory_reminder' ? (
                  <span className="automation-task-note">
                    到期复习 {memoryDueCount} 条
                  </span>
                ) : null}

                <label>
                  <span>失败重试</span>
                  <NativeTextField
                    type="number"
                    min={0}
                    max={10}
                    value={task.maxRetries}
                    onChange={(event) => onUpdateTask(kind, { maxRetries: Number(event.target.value) })}
                  />
                </label>

                <span className="automation-task-note">
                  <CalendarClock size={14} />
                  下次 {formatAutomationTime(task.nextRunAt)} · 上次 {formatAutomationTime(task.lastRunAt)}
                </span>

                {task.nextRetryAt ? (
                  <span className="automation-task-note">
                    第 {task.retryCount} 次失败 · {formatAutomationTime(task.nextRetryAt)} 重试
                  </span>
                ) : null}

                {task.recentRuns.slice(0, 3).map((run) => (
                  <span className="automation-task-note" key={run.id}>
                    {formatAutomationTime(run.startedAt)} · {runTriggerLabel(run.triggerSource)}
                    第 {run.attempt} 次 · {run.status === 'success' ? '成功' : run.status === 'error' ? '失败' : '执行中'}
                  </span>
                ))}

                <NativeButton
                  className="native-action-button compact"
                  type="button"
                  disabled={busy || !statusOk || ['queued', 'running', 'retrying'].includes(task.lastStatus)}
                  onClick={() => void onRunTask(kind)}
                >
                  <Play size={14} />
                  <span>{meta.runLabel}</span>
                </NativeButton>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
