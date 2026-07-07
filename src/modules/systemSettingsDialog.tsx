import { ArrowDown, ArrowUp, Brain, Database, FileText, History, ImagePlus, Layers, Monitor, Moon, QrCode, RefreshCw, RotateCcw, Settings, Shuffle, Sun, Upload, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import type {
  DataDiagnostics,
  DbConfig,
  MaterialGroup,
  MediaConsistencyReport,
  OperationJournalEntry,
  RecycleEntry,
  ServerOpsStatus,
  TagStat,
} from './appSupport'
import { OpsGovernancePanel } from './opsPanel'
import { TagCenterPanel } from './tagCenterPanel'
import { TemplateCenterPanel } from './templateCenterPanel'
import type { AutoTagRule, AutoTagRuleDraft, TagCenterEntry, TagCenterQuery, TagCenterResult } from './tagCenterTypes'
import type { ConfigTemplate, ConfigTemplateType } from './configTemplateTypes'
import type { AccessAuditState, AccessSessionRevokeMode } from './accessAuditTypes'
import { AutomationPanel } from './automationPanel'
import type { AutomationTaskConfig, AutomationTaskKind, AutomationTaskPatch } from './automationTypes'
import { OpenCapabilitiesPanel } from './openCapabilitiesPanel'
import type { OpenCapabilitySettings, OpenExportFormat, OpenImportKind } from './openCapabilitiesTypes'
import { AnalyticsReportPanel } from './analyticsReportPanel'
import { NativeButton, NativeSegmentedControl, NativeTextField } from '../ui/native'
import type { OperationJournalQuery } from './backendHooks'
import type { WorkspaceModule } from './workspaceShell'
import { THEME_OPTIONS, workspaceModuleLabel, type UserThemeMode } from './userExperience'

type DbConfigProfile = {
  id: string
  name: string
  config: DbConfig
  createdAt: string
  updatedAt: string
}

const DB_CONFIG_PROFILES_KEY = 'random-token-studio-db-config-profiles'

function dbConfigProfileConfig(config: DbConfig): DbConfig {
  return {
    ...config,
    password: '',
  }
}

function loadDbConfigProfiles(): DbConfigProfile[] {
  try {
    const value = JSON.parse(window.localStorage.getItem(DB_CONFIG_PROFILES_KEY) || '[]')
    return Array.isArray(value)
      ? value
        .filter((profile) => profile?.id && profile?.config)
        .map((profile) => ({ ...profile, config: dbConfigProfileConfig(profile.config) }))
      : []
  } catch {
    return []
  }
}

function saveDbConfigProfiles(profiles: DbConfigProfile[]) {
  try {
    window.localStorage.setItem(
      DB_CONFIG_PROFILES_KEY,
      JSON.stringify(profiles.map((profile) => ({ ...profile, config: dbConfigProfileConfig(profile.config) }))),
    )
  } catch {
    // 配置档案只是本机便捷入口，保存失败不阻断数据库连接。
  }
}

function dbConfigProfileId(config: DbConfig) {
  return [config.host.trim(), config.port, config.user.trim(), config.database.trim()].join('|')
}

function dbConfigProfileName(config: DbConfig) {
  return `${config.user || 'user'}@${config.host || 'host'}:${config.port || 3306}/${config.database || 'database'}`
}

const THEME_SEGMENTED_OPTIONS = THEME_OPTIONS.map((option) => ({
  value: option.value,
  label: (
    <>
      {option.value === 'system' ? <Monitor size={14} /> : option.value === 'light' ? <Sun size={14} /> : <Moon size={14} />}
      {option.label}
    </>
  ),
}))

function workspaceOrderIcon(module: WorkspaceModule) {
  if (module === 'generator') return <Shuffle size={16} />
  if (module === 'history') return <History size={16} />
  if (module === 'memory') return <Brain size={16} />
  if (module === 'materials') return <Layers size={16} />
  if (module === 'backgrounds') return <ImagePlus size={16} />
  return <Upload size={16} />
}

export type SystemSettingsDialogProps = {
  busy: boolean
  statusOk: boolean
  browserMode: boolean
  browserAddress: string
  dbConfig: DbConfig
  opsStatus: ServerOpsStatus | null
  recycleBin: RecycleEntry[]
  operationJournal: OperationJournalEntry[]
  mediaConsistencyReport: MediaConsistencyReport | null
  dataDiagnostics: DataDiagnostics | null
  tagStats: TagStat[]
  groups: MaterialGroup[]
  selectedGroupId: number | null
  configTemplates: ConfigTemplate[]
  activeTemplateType: ConfigTemplateType
  automationTasks: Record<AutomationTaskKind, AutomationTaskConfig>
  openApiToken: string
  openBookmarkToken: string
  openCapabilitySettings: OpenCapabilitySettings
  memoryDueCount: number
  themeMode: UserThemeMode
  browserAccessQrSvg: string
  workspaceModuleOrder: WorkspaceModule[]
  initialTagSearch?: string
  onClose: () => void
  onThemeModeChange: (mode: UserThemeMode) => void | Promise<void>
  onMoveWorkspaceModule: (module: WorkspaceModule, direction: -1 | 1) => void
  onResetWorkspaceModuleOrder: () => void
  onDbConfigChange: (patch: Partial<DbConfig>) => void
  onTestDb: () => void | Promise<void>
  onInitializeDb: () => void | Promise<void>
  onApplyAutoTagRules: () => Promise<boolean>
  onCleanupUnusedTags: () => Promise<boolean>
  onDeleteAutoTagRule: (id: number) => Promise<boolean>
  onLoadTagCenter: (query: TagCenterQuery) => Promise<TagCenterResult>
  onLoadTagSuggestions: (searchTerm: string) => Promise<TagCenterEntry[]>
  onListAutoTagRules: () => Promise<AutoTagRule[]>
  onRenameTag: (name: string, newName: string) => Promise<boolean>
  onMergeTags: (sourceName: string, targetName: string) => Promise<boolean>
  onDeleteTag: (name: string) => Promise<boolean>
  onSaveAutoTagRule: (rule: AutoTagRuleDraft) => Promise<boolean>
  onUpdateTagMeta: (name: string, color: string | null, groupName: string | null) => Promise<boolean>
  onApplyConfigTemplate: (template: ConfigTemplate, targetGroupId: number | null) => Promise<boolean>
  onCopyConfigTemplate: (template: ConfigTemplate) => Promise<boolean>
  onDeleteConfigTemplate: (template: ConfigTemplate) => Promise<boolean>
  onRefreshConfigTemplates: () => void | Promise<void>
  onSaveCurrentConfigTemplate: (templateType: ConfigTemplateType, name: string) => Promise<boolean>
  onTemplateTypeChange: (templateType: ConfigTemplateType) => void
  onUpdateAutomationTask: (kind: AutomationTaskKind, patch: AutomationTaskPatch) => void
  onRunAutomationTask: (kind: AutomationTaskKind) => void | Promise<boolean>
  onCopyOpenCapabilityText: (value: string) => void
  onExportOpenCapability: (format: OpenExportFormat) => void | Promise<void>
  onImportOpenCapability: (kind: OpenImportKind) => void | Promise<void>
  onIssueOpenApiToken: () => void | Promise<void>
  onSaveOpenCapabilitySettings: () => void | Promise<void>
  onOpenCapabilitySettingsChange: (settings: OpenCapabilitySettings) => void
  onTestOpenWebhook: () => void | Promise<void>
  onExportBackup: () => void | Promise<void>
  onImportBackup: () => void | Promise<void>
  onExportDiagnosticBundle: () => void | Promise<void>
  onRefreshOpsStatus: () => void | Promise<void>
  onRefreshGovernance: () => void | Promise<void>
  onRunDataDiagnostics: () => void | Promise<void>
  onRunMediaConsistencyCheck: () => void | Promise<void>
  onRestoreRecycleEntry: (entry: RecycleEntry) => void | Promise<void>
  onUndoOperationEntry: (entry: OperationJournalEntry) => void | Promise<void>
  onFilterOperationJournal: (query: OperationJournalQuery) => void | Promise<void>
  onLoadAccessAudit: () => Promise<AccessAuditState>
  onRevokeAccessSessions: (mode: AccessSessionRevokeMode, sessionId?: string) => Promise<boolean>
  onSaveAccessMode: (readOnly: boolean) => Promise<boolean>
}

// 中文注释：是什么：SystemSettingsDialog 的 React 组件函数；为什么：组件通常承载界面状态和事件边界，需要明确渲染入口职责；用处：渲染对应界面并连接必要交互；目的：帮助维护时快速区分组件、Hook 与普通工具函数。
export function SystemSettingsDialog({
  busy,
  statusOk,
  browserMode,
  browserAddress,
  dbConfig,
  opsStatus,
  recycleBin,
  operationJournal,
  mediaConsistencyReport,
  dataDiagnostics,
  tagStats,
  groups,
  selectedGroupId,
  configTemplates,
  activeTemplateType,
  automationTasks,
  openApiToken,
  openBookmarkToken,
  openCapabilitySettings,
  memoryDueCount,
  themeMode,
  browserAccessQrSvg,
  workspaceModuleOrder,
  initialTagSearch,
  onClose,
  onThemeModeChange,
  onMoveWorkspaceModule,
  onResetWorkspaceModuleOrder,
  onDbConfigChange,
  onTestDb,
  onInitializeDb,
  onApplyAutoTagRules,
  onCleanupUnusedTags,
  onDeleteAutoTagRule,
  onLoadTagCenter,
  onLoadTagSuggestions,
  onListAutoTagRules,
  onRenameTag,
  onMergeTags,
  onDeleteTag,
  onSaveAutoTagRule,
  onUpdateTagMeta,
  onApplyConfigTemplate,
  onCopyConfigTemplate,
  onDeleteConfigTemplate,
  onRefreshConfigTemplates,
  onSaveCurrentConfigTemplate,
  onTemplateTypeChange,
  onUpdateAutomationTask,
  onRunAutomationTask,
  onCopyOpenCapabilityText,
  onExportOpenCapability,
  onImportOpenCapability,
  onIssueOpenApiToken,
  onSaveOpenCapabilitySettings,
  onOpenCapabilitySettingsChange,
  onTestOpenWebhook,
  onExportBackup,
  onImportBackup,
  onExportDiagnosticBundle,
  onRefreshOpsStatus,
  onRefreshGovernance,
  onRunDataDiagnostics,
  onRunMediaConsistencyCheck,
  onRestoreRecycleEntry,
  onUndoOperationEntry,
  onFilterOperationJournal,
  onLoadAccessAudit,
  onRevokeAccessSessions,
  onSaveAccessMode,
}: SystemSettingsDialogProps) {
  const [dbProfileName, setDbProfileName] = useState('')
  const [dbProfiles, setDbProfiles] = useState<DbConfigProfile[]>(loadDbConfigProfiles)
  const activeProfileId = useMemo(() => dbConfigProfileId(dbConfig), [dbConfig])

  function persistDbProfiles(next: DbConfigProfile[]) {
    setDbProfiles(next)
    saveDbConfigProfiles(next)
  }

  function saveCurrentDbProfile() {
    const now = new Date().toISOString()
    const id = activeProfileId
    const name = (dbProfileName.trim() || dbConfigProfileName(dbConfig)).slice(0, 80)
    const existing = dbProfiles.find((profile) => profile.id === id)
    const nextProfile: DbConfigProfile = {
      id,
      name,
      config: dbConfigProfileConfig(dbConfig),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }
    persistDbProfiles([nextProfile, ...dbProfiles.filter((profile) => profile.id !== id)].slice(0, 20))
    setDbProfileName('')
  }

  function deleteDbProfile(id: string) {
    persistDbProfiles(dbProfiles.filter((profile) => profile.id !== id))
  }

  return (
    <section
      className="system-settings-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="MySQL 与运维设置"
      aria-busy={busy}
      data-dialog-busy={busy ? 'true' : undefined}
      onMouseDown={
        /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
        (event) => {
        if (!busy && event.target === event.currentTarget) onClose()
      }}
    >
      <div className="system-settings-drawer">
        <header className="system-settings-header">
          <div className="system-settings-title">
            <span className="eyebrow">系统</span>
            <strong>MySQL 与运维设置</strong>
            <small>{statusOk ? '数据库已连接' : '请先配置并初始化数据库'}</small>
          </div>
          <NativeButton
            className="native-icon-action"
            type="button"
            title="关闭"
            aria-label="关闭 MySQL 与运维设置"
            onClick={onClose}
            disabled={busy}
          >
            <X size={18} />
          </NativeButton>
        </header>

        <div className="system-settings-summary" aria-label="系统状态摘要">
          <span>
            <small>数据库</small>
            <strong>{statusOk ? 'MySQL 已连接' : 'MySQL 未就绪'}</strong>
          </span>
          <span>
            <small>运行模式</small>
            <strong>{browserMode ? '浏览器模式' : '桌面模式'}</strong>
          </span>
          <span>
            <small>服务器</small>
            <strong>{opsStatus?.ok ? '运维正常' : '待检查'}</strong>
          </span>
          <span>
            <small>回收站</small>
            <strong>{recycleBin.length} 条</strong>
          </span>
        </div>

        <div className="system-settings-body mysql-page">
          <div className="system-settings-primary">
            <section className="system-settings-card system-settings-connection-card">
              <div className="system-settings-card-head">
                <span className="eyebrow">连接</span>
                <strong>本地 MySQL</strong>
                <small>用于保存素材、生成历史、图片资源和系统规则。</small>
              </div>

              <div className="form-grid mysql-grid">
                <label>
                  <span>主机</span>
                  <NativeTextField
                    value={dbConfig.host}
                    onChange={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      (event) => onDbConfigChange({ host: event.target.value })}
                  />
                </label>
                <label>
                  <span>端口</span>
                  <NativeTextField
                    type="number"
                    min={1}
                    max={65535}
                    value={dbConfig.port}
                    onChange={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      (event) => onDbConfigChange({ port: Number(event.target.value) })}
                  />
                </label>
                <label>
                  <span>用户</span>
                  <NativeTextField
                    value={dbConfig.user}
                    onChange={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      (event) => onDbConfigChange({ user: event.target.value })}
                  />
                </label>
                <label>
                  <span>密码</span>
                  <NativeTextField
                    type="password"
                    value={dbConfig.password}
                    onChange={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      (event) => onDbConfigChange({ password: event.target.value })}
                  />
                </label>
                <label className="wide">
                  <span>数据库</span>
                  <NativeTextField
                    value={dbConfig.database}
                    onChange={
                      /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
                      (event) => onDbConfigChange({ database: event.target.value })}
                  />
                </label>
              </div>

              <div className="db-profile-box">
                <div className="db-profile-save">
                  <NativeTextField
                    aria-label="配置名称"
                    placeholder={dbConfigProfileName(dbConfig)}
                    value={dbProfileName}
                    onChange={(event) => setDbProfileName(event.target.value)}
                  />
                  <NativeButton className="native-action-button" type="button" onClick={saveCurrentDbProfile} disabled={busy}>
                    <span>保存配置</span>
                  </NativeButton>
                </div>
                {dbProfiles.length ? (
                  <div className="db-profile-list" aria-label="MySQL 配置档案">
                    {dbProfiles.map((profile) => (
                      <div className="db-profile-row" key={profile.id}>
                        <span>
                          <strong>{profile.name}</strong>
                          <small>{profile.config.host}:{profile.config.port}/{profile.config.database}</small>
                        </span>
                        <div className="button-row">
                          <NativeButton
                            className="native-action-button compact"
                            type="button"
                            onClick={() => onDbConfigChange(dbConfigProfileConfig(profile.config))}
                            disabled={busy || profile.id === activeProfileId}
                          >
                            <span>{profile.id === activeProfileId ? '当前' : '应用'}</span>
                          </NativeButton>
                          <NativeButton className="native-action-button compact danger-text" type="button" onClick={() => deleteDbProfile(profile.id)} disabled={busy}>
                            <span>删除</span>
                          </NativeButton>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="button-row stretch system-settings-actions">
                <NativeButton className="native-action-button" onClick={onTestDb} disabled={busy}>
                  <RefreshCw size={17} />
                  <span>测试</span>
                </NativeButton>
                <NativeButton className="native-action-button primary" onClick={onInitializeDb} disabled={busy}>
                  <Database size={17} />
                  <span>保存并初始化</span>
                </NativeButton>
              </div>
            </section>

            <section className="system-settings-card experience-settings-card">
              <div className="system-settings-card-head">
                <span className="eyebrow">体验</span>
                <strong>界面与访问</strong>
                <small>管理主题、手机扫码入口和首页模块顺序，这些设置保持为通用本机偏好。</small>
              </div>

              <div className="experience-settings-grid">
                <section className="experience-setting-block">
                  <div>
                    <strong>主题模式</strong>
                    <small>手动切换深色、浅色，或继续跟随系统。</small>
                  </div>
                  <NativeSegmentedControl<UserThemeMode>
                    label="主题模式"
                    value={themeMode}
                    options={THEME_SEGMENTED_OPTIONS}
                    onChange={onThemeModeChange}
                  />
                </section>

                <section className="experience-setting-block">
                  <div>
                    <strong>首页模块顺序</strong>
                    <small>影响侧栏模块顺序和 Command + 数字快捷键。</small>
                  </div>
                  <div className="workspace-order-list">
                    {workspaceModuleOrder.map((module, index) => (
                      <div className="workspace-order-row" key={module}>
                        <span>
                          {workspaceOrderIcon(module)}
                          <strong>{workspaceModuleLabel(module)}</strong>
                        </span>
                        <div className="button-row">
                          <NativeButton
                            className="native-icon-action compact"
                            type="button"
                            title="上移"
                            aria-label={`${workspaceModuleLabel(module)}上移`}
                            onClick={() => onMoveWorkspaceModule(module, -1)}
                            disabled={busy || index === 0}
                          >
                            <ArrowUp size={14} />
                          </NativeButton>
                          <NativeButton
                            className="native-icon-action compact"
                            type="button"
                            title="下移"
                            aria-label={`${workspaceModuleLabel(module)}下移`}
                            onClick={() => onMoveWorkspaceModule(module, 1)}
                            disabled={busy || index === workspaceModuleOrder.length - 1}
                          >
                            <ArrowDown size={14} />
                          </NativeButton>
                        </div>
                      </div>
                    ))}
                  </div>
                  <NativeButton className="native-action-button compact" type="button" onClick={onResetWorkspaceModuleOrder} disabled={busy}>
                    <RotateCcw size={15} />
                    <span>恢复默认顺序</span>
                  </NativeButton>
                </section>

                {browserMode ? (
                  <section className="experience-setting-block mobile-qr-block">
                    <div>
                      <strong>移动端扫码访问</strong>
                      <small>{browserAddress}</small>
                    </div>
                    <div className="mobile-access-qr">
                      {browserAccessQrSvg ? (
                        <span dangerouslySetInnerHTML={{ __html: browserAccessQrSvg }} />
                      ) : (
                        <QrCode size={72} />
                      )}
                    </div>
                  </section>
                ) : null}
              </div>
            </section>

            <TagCenterPanel
              busy={busy}
              initialTags={tagStats}
              initialSearchTerm={initialTagSearch}
              statusOk={statusOk}
              onApplyAutoTagRules={onApplyAutoTagRules}
              onCleanupUnusedTags={onCleanupUnusedTags}
              onDeleteAutoTagRule={onDeleteAutoTagRule}
              onLoadTagCenter={onLoadTagCenter}
              onLoadTagSuggestions={onLoadTagSuggestions}
              onListAutoTagRules={onListAutoTagRules}
              onRenameTag={onRenameTag}
              onMergeTags={onMergeTags}
              onDeleteTag={onDeleteTag}
              onSaveAutoTagRule={onSaveAutoTagRule}
              onUpdateTagMeta={onUpdateTagMeta}
            />

            <TemplateCenterPanel
              activeType={activeTemplateType}
              busy={busy}
              groups={groups}
              selectedGroupId={selectedGroupId}
              statusOk={statusOk}
              templates={configTemplates}
              onApplyTemplate={onApplyConfigTemplate}
              onCopyTemplate={onCopyConfigTemplate}
              onDeleteTemplate={onDeleteConfigTemplate}
              onRefreshTemplates={onRefreshConfigTemplates}
              onSaveCurrentTemplate={onSaveCurrentConfigTemplate}
              onTypeChange={onTemplateTypeChange}
            />

            <AutomationPanel
              busy={busy}
              statusOk={statusOk}
              tasks={automationTasks}
              groups={groups}
              memoryDueCount={memoryDueCount}
              onUpdateTask={onUpdateAutomationTask}
              onRunTask={onRunAutomationTask}
            />

            <OpenCapabilitiesPanel
              apiToken={openApiToken}
              bookmarkToken={openBookmarkToken}
              browserAddress={browserAddress}
              browserMode={browserMode}
              busy={busy}
              settings={openCapabilitySettings}
              statusOk={statusOk}
              onCopyText={onCopyOpenCapabilityText}
              onExport={onExportOpenCapability}
              onImport={onImportOpenCapability}
              onIssueApiToken={onIssueOpenApiToken}
              onSaveSettings={onSaveOpenCapabilitySettings}
              onSettingsChange={onOpenCapabilitySettingsChange}
              onTestWebhook={onTestOpenWebhook}
            />

            <AnalyticsReportPanel
              busy={busy}
              statusOk={statusOk}
            />

            <section className="system-settings-card system-settings-data-card">
              <div className="system-settings-card-head">
                <span className="eyebrow">数据</span>
                <strong>表结构与访问</strong>
                <small>初始化会创建公共产品需要的通用数据表。</small>
              </div>

              <div className="schema-box">
                <FileText size={18} />
                <span>
                  material_groups / material_items / material_assets / generation_history /
                  generation_history_assets / generation_presets / memory_plans / memory_reviews /
                  quote_groups / quote_items / app_settings
                </span>
              </div>

              <div className="schema-box warning">
                <Settings size={18} />
                <span>密码会保存在本机配置文件中，界面和手机接口不会回显已保存密码。</span>
              </div>

              {browserMode ? (
                <div className="schema-box">
                  <Database size={18} />
                  <span>
                    当前为手机浏览器模式。手机和电脑连接同一 Wi-Fi 后，使用当前地址访问：
                    {browserAddress}
                  </span>
                </div>
              ) : null}
            </section>
          </div>

          <aside className="system-settings-governance" aria-label="运维与恢复">
            <div className="system-settings-card-head system-settings-governance-head">
              <span className="eyebrow">治理</span>
              <strong>数据治理中心</strong>
              <small>集中处理备份恢复、媒体巡检、回收站和操作审计。</small>
            </div>
            <OpsGovernancePanel
              statusOk={statusOk}
              busy={busy}
              browserMode={browserMode}
              opsStatus={opsStatus}
              recycleBin={recycleBin}
              operationJournal={operationJournal}
              mediaConsistencyReport={mediaConsistencyReport}
              dataDiagnostics={dataDiagnostics}
              onExportBackup={onExportBackup}
              onImportBackup={onImportBackup}
              onExportDiagnosticBundle={onExportDiagnosticBundle}
              onRefreshOpsStatus={onRefreshOpsStatus}
              onRefreshGovernance={onRefreshGovernance}
              onRunDataDiagnostics={onRunDataDiagnostics}
              onRunMediaConsistencyCheck={onRunMediaConsistencyCheck}
              onRestoreRecycleEntry={onRestoreRecycleEntry}
              onUndoOperationEntry={onUndoOperationEntry}
              onFilterOperationJournal={onFilterOperationJournal}
              onLoadAccessAudit={onLoadAccessAudit}
              onRevokeAccessSessions={onRevokeAccessSessions}
              onSaveAccessMode={onSaveAccessMode}
            />
          </aside>
        </div>
      </div>
    </section>
  )
}
