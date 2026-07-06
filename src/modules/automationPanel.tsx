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
import { NativeButton, NativeSelectField, NativeSwitch, NativeTextField } from '../ui/native'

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
  if (task.lastStatus === 'running') return '执行中'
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

// 中文注释：自动化面板只维护调度参数，具体动作复用主应用已有生成、备份、导入和治理流程。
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
        <small>本机定时调度生成、备份、清理、巡检、复习提醒和导入后规则。</small>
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
                  </>
                ) : null}

                {kind === 'memory_reminder' ? (
                  <span className="automation-task-note">
                    到期复习 {memoryDueCount} 条
                  </span>
                ) : null}

                <span className="automation-task-note">
                  <CalendarClock size={14} />
                  下次 {formatAutomationTime(task.nextRunAt)} · 上次 {formatAutomationTime(task.lastRunAt)}
                </span>

                <NativeButton
                  className="native-action-button compact"
                  type="button"
                  disabled={busy || !statusOk || task.lastStatus === 'running'}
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
