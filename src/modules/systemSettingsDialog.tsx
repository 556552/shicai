import { ArrowDown, ArrowUp, Database, FileText, Monitor, Moon, QrCode, RefreshCw, RotateCcw, Settings, Sun, X } from 'lucide-react'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import qrcode from 'qrcode-generator'
import DOMPurify from 'dompurify'
import connectionNoteIcon from '../assets/dialogs/connection-note.svg'
import type {
  DataDiagnostics,
  DbConfig,
  MaterialGroup,
  MediaConsistencyReport,
  MutationResult,
  OperationJournalEntry,
  RecycleEntry,
  ServerOpsStatus,
  TagStat,
} from './appSupport'
import { opsStatusSummaryLabel } from './opsStatusLabel'
import { OpsGovernancePanel } from './opsPanel'
import { TagCenterPanel } from './tagCenterPanel'
import { TemplateCenterPanel } from './templateCenterPanel'
import type { AutoTagRule, AutoTagRuleDraft, TagCenterEntry, TagCenterQuery, TagCenterResult } from './tagCenterTypes'
import type { ConfigTemplate, ConfigTemplateType } from './configTemplateTypes'
import type { BuiltInSceneTemplatePackage } from './sceneTemplatePackages'
import type { AccessAuditState, AccessSessionRevokeMode } from './accessAuditTypes'
import { AutomationPanel } from './automationPanel'
import type { AutomationTaskConfig, AutomationTaskKind, AutomationTaskPatch } from './automationTypes'
import { OpenCapabilitiesPanel } from './openCapabilitiesPanel'
import type { OpenCapabilitySettings, OpenExportFormat, OpenImportKind } from './openCapabilitiesTypes'
import { AnalyticsReportPanel } from './analyticsReportPanel'
import { DialogPortal, NativeButton, NativeDialog, NativeSegmentedControl, NativeTextField } from '../ui/native'
import { useDismissTransition } from '../ui/useDismissTransition'
import { runUiAction } from '../ui/asyncAction'
import type { OperationJournalQuery } from './backendHooks'
import { WorkspaceIcon } from './workspaceIdentity'
import { workspaceModuleLabel, type WorkspaceModule } from './workspaceRegistry'
import { THEME_OPTIONS, type UserThemeMode } from './userExperience'
import type { BackgroundsWorkspacePageProps } from './backgroundsWorkspacePage'
import { ReleaseCenterPanel } from './releaseCenterPanel'
import { useMobileTabBarLayout } from './useAppEnvironment'
import { AppearanceSettingsPanel } from './appearanceSettingsPanel'
import { IconSettingsPanel } from './iconSettingsPanel'

// 中文注释：背景库面板保持独立懒分包（check:lazy-chunks 契约），仅在进入「个性化」页签时载入。
const BackgroundsPersonalizationPanel = lazy(async () => {
  const module = await import('./backgroundsWorkspacePage')
  return { default: module.BackgroundsWorkspacePage }
})

export type SystemSettingsLevel = 'basic' | 'personalization' | 'advanced'

export type DbConfigProfile = {
  id: string
  name: string
  config: DbConfig
  createdAt: string
  updatedAt: string
}

const DB_CONFIG_PROFILES_KEY = 'random-token-studio-db-config-profiles'

function databaseConfigIsLocked(dbConfig: DbConfig, browserMode: boolean) {
  if (dbConfig.configLocked === true) return true
  if (dbConfig.configLocked === false) return false
  return browserMode
}

function mobileAccessQrSvg(value: string) {
  if (!value.trim()) return ''
  try {
    const qr = qrcode(0, 'M')
    qr.addData(value)
    qr.make()
    const svg = qr.createSvgTag({ scalable: true, margin: 2, cellSize: 4 })
    // 二维码取自本机地址，仍按展示层同一策略消毒，纵深防御一致。
    return DOMPurify.sanitize(svg, {
      USE_PROFILES: { svg: true, svgFilters: true },
      FORBID_TAGS: ['script', 'foreignObject'],
      FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'style'],
    })
  } catch {
    return ''
  }
}

function dbConfigProfileConfig(config: DbConfig): DbConfig {
  return {
    ...config,
    password: '',
  }
}

// eslint-disable-next-line react-refresh/only-export-components -- 纯数据归一化需要独立回归测试。
export function normalizeDbConfigProfiles(value: unknown): DbConfigProfile[] {
  if (!Array.isArray(value)) return []
  return value
    .map((profile): DbConfigProfile | null => {
      if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return null
      const source = profile as Record<string, unknown>
      const rawConfig = source.config
      if (!rawConfig || typeof rawConfig !== 'object' || Array.isArray(rawConfig)) return null
      const configSource = rawConfig as Record<string, unknown>
      const driver = configSource.driver === 'mysql' ? 'mysql' : configSource.driver === 'sqlite' ? 'sqlite' : null
      if (!driver) return null
      const config: DbConfig = {
        driver,
        path: dbProfileText(configSource.path),
        host: dbProfileText(configSource.host),
        port: driver === 'mysql' ? Math.min(65535, Math.max(1, Math.trunc(Number(configSource.port) || 3306))) : 0,
        user: dbProfileText(configSource.user),
        password: '',
        database: dbProfileText(configSource.database) || 'random_token_studio',
      }
      const now = new Date().toISOString()
      return {
        id: dbProfileText(source.id).trim().slice(0, 300) || dbConfigProfileId(config),
        name: dbProfileText(source.name).trim().slice(0, 80) || dbConfigProfileName(config),
        config,
        createdAt: dbProfileText(source.createdAt) || now,
        updatedAt: dbProfileText(source.updatedAt) || now,
      }
    })
    .filter((profile): profile is DbConfigProfile => profile !== null)
    .slice(0, 20)
}

function loadDbConfigProfiles(): DbConfigProfile[] {
  try {
    return normalizeDbConfigProfiles(JSON.parse(window.localStorage.getItem(DB_CONFIG_PROFILES_KEY) || '[]') as unknown)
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
  if (config.driver === 'sqlite') return `sqlite|${config.path}`
  return [config.host.trim(), config.port, config.user.trim(), config.database.trim()].join('|')
}

function dbConfigProfileName(config: DbConfig) {
  if (config.driver === 'sqlite') return `本地 · ${config.path || 'SQLite'}`
  return `${config.user || 'user'}@${config.host || 'host'}:${config.port || 3306}/${config.database || 'database'}`
}

function dbProfileText(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : ''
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
  return <WorkspaceIcon module={module} size="compact" />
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
  workspaceModuleOrder: WorkspaceModule[]
  personalization: BackgroundsWorkspacePageProps
  initialSettingsLevel?: SystemSettingsLevel
  initialTagSearch?: string
  onClose: () => void
  onSettingsLevelChange?: (level: SystemSettingsLevel) => void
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
  onApplyScenePackage: (scene: BuiltInSceneTemplatePackage, targetGroupId: number | null) => Promise<boolean>
  onCopyConfigTemplate: (template: ConfigTemplate) => Promise<boolean>
  onDeleteConfigTemplate: (template: ConfigTemplate) => Promise<boolean>
  onRefreshConfigTemplates: () => void | Promise<void>
  onSaveCurrentConfigTemplate: (templateType: ConfigTemplateType, name: string) => Promise<boolean>
  onSaveScenePackage: (name: string, description: string | null, config: Record<string, unknown>) => Promise<boolean>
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
  onManagedBackupRestored: (result: MutationResult) => void | Promise<void>
  onExportDiagnosticBundle: () => void | Promise<void>
  onRefreshOpsStatus: () => void | Promise<void>
  onRefreshGovernance: () => void | Promise<void>
  onRunDataDiagnostics: () => void | Promise<void>
  onRunMediaConsistencyCheck: () => void | Promise<void>
  onRestoreRecycleEntry: (entry: RecycleEntry | RecycleEntry[]) => Promise<RecycleEntry[]>
  onUndoOperationEntry: (entry: OperationJournalEntry | OperationJournalEntry[]) => Promise<OperationJournalEntry[]>
  onFilterOperationJournal: (query: OperationJournalQuery) => void | Promise<void>
  onLoadAccessAudit: () => Promise<AccessAuditState>
  onRevokeAccessSessions: (mode: AccessSessionRevokeMode, sessionId?: string) => Promise<boolean>
  onSaveAccessMode: (readOnly: boolean) => Promise<boolean>
}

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
  workspaceModuleOrder,
  personalization,
  initialSettingsLevel = 'basic',
  initialTagSearch,
  onClose,
  onSettingsLevelChange,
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
  onApplyScenePackage,
  onCopyConfigTemplate,
  onDeleteConfigTemplate,
  onRefreshConfigTemplates,
  onSaveCurrentConfigTemplate,
  onSaveScenePackage,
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
  onManagedBackupRestored,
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
  const [settingsLevel, setSettingsLevel] = useState<SystemSettingsLevel>(initialSettingsLevel)
  // 中文注释：把当前页签同步给 App——背景数据加载与弹层守卫依赖「个性化页签是否可见」。
  useEffect(() => {
    onSettingsLevelChange?.(settingsLevel)
  }, [onSettingsLevelChange, settingsLevel])
  const [connectionInfoOpen, setConnectionInfoOpen] = useState(false)
  const [dbProfileName, setDbProfileName] = useState('')
  const [dbProfiles, setDbProfiles] = useState<DbConfigProfile[]>(loadDbConfigProfiles)
  const databaseConfigLocked = databaseConfigIsLocked(dbConfig, browserMode)
  const activeProfileId = useMemo(() => dbConfigProfileId(dbConfig), [dbConfig])
  const browserAccessQrSvg = useMemo(
    () => browserMode ? mobileAccessQrSvg(browserAddress) : '',
    [browserAddress, browserMode],
  )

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

  const { closing, requestClose } = useDismissTransition(onClose)
  const leaveWorkspaceChrome = useMobileTabBarLayout()

  return (
    <DialogPortal>
    <section
      className={`system-settings-overlay${closing ? ' closing' : ''}`}
      role="dialog"
      aria-modal={!leaveWorkspaceChrome}
      {...(leaveWorkspaceChrome ? { 'data-leave-workspace-chrome': '' } : {})}
      aria-label="系统设置"
      aria-busy={busy}
      data-dialog-busy={busy ? 'true' : undefined}
      onMouseDown={
        (event) => {
        if (!busy && event.target === event.currentTarget) requestClose()
      }}
    >
      <div className={`system-settings-drawer${closing ? ' closing' : ''}`} data-settings-level={settingsLevel}>
        <header className="system-settings-header">
          <div className="system-settings-title">
            <span className="eyebrow">系统</span>
            <strong>设置</strong>
            <small>{settingsLevel === 'basic'
              ? '常用体验与连接设置'
              : settingsLevel === 'personalization'
                ? '背景与环境个性化'
                : '模板、自动化与数据治理'}</small>
          </div>
          <NativeSegmentedControl
            className="system-settings-level-switch"
            label="设置层级"
            value={settingsLevel}
            onChange={setSettingsLevel}
            options={[
              { value: 'basic', label: '基础' },
              { value: 'personalization', label: '个性化', testId: 'settings-personalization-toggle' },
              { value: 'advanced', label: '高级' },
            ]}
          />
          <NativeButton
            className="native-icon-action"
            type="button"
            title="关闭"
            aria-label="关闭系统设置"
            onClick={requestClose}
            disabled={busy}
          >
            <X size={18} />
          </NativeButton>
        </header>

        <div className="system-settings-summary" aria-label="系统状态摘要">
          <span>
            <small>数据库</small>
            <strong className={statusOk ? 'settings-database-status connected' : 'settings-database-status disconnected'}>{dbConfig.driver === 'sqlite'
              ? statusOk ? 'SQLite 已连接' : 'SQLite 未就绪'
              : statusOk ? 'MySQL 已连接' : 'MySQL 未就绪'}</strong>
          </span>
          <span>
            <small>运行模式</small>
            <strong>{browserMode ? '浏览器模式' : '桌面模式'}</strong>
          </span>
          <span>
            <small>服务器</small>
            <strong>{opsStatusSummaryLabel(opsStatus)}</strong>
          </span>
          <span>
            <small>回收站</small>
            <strong>{recycleBin.length} 条</strong>
          </span>
        </div>

        <div className="system-settings-body mysql-page">
          <div className="system-settings-primary">
            {settingsLevel === 'personalization' ? (
              <div className="system-settings-personalization-content">
                <Suspense fallback={<div className="native-empty-state">正在载入背景库...</div>}>
                  <BackgroundsPersonalizationPanel {...personalization} />
                </Suspense>
              </div>
            ) : settingsLevel === 'basic' ? (
              <>
            <section className="system-settings-card experience-theme-card">
              <div className="system-settings-card-head">
                <span className="eyebrow">体验</span>
                <strong>主题模式</strong>
                <small>手动切换深色、浅色，或继续跟随系统。</small>
              </div>
              <NativeSegmentedControl<UserThemeMode>
                label="主题模式"
                value={themeMode}
                options={THEME_SEGMENTED_OPTIONS}
                onChange={(mode) => runUiAction(() => onThemeModeChange(mode))}
              />
            </section>
            <AppearanceSettingsPanel disabled={busy} />
            <IconSettingsPanel disabled={busy} />

            <section className="system-settings-card system-settings-connection-card">
              <NativeButton className="native-action-button" onClick={() => setConnectionInfoOpen(true)}><Database size={16} /><span>数据连接</span></NativeButton>
              <div className="system-settings-card-head">
                <span className="eyebrow">连接</span>
                <strong>{dbConfig.driver === 'mysql' ? 'MySQL 服务数据库' : 'SQLite 本地数据库'}</strong>
                <small>{databaseConfigLocked
                  ? '云端数据库已托管，连接由服务维护。'
                  : dbConfig.driver === 'mysql' ? '适合服务器部署与多连接访问。' : '零配置、单文件，适合本机默认使用。'}</small>
              </div>

              {databaseConfigLocked ? null : (
              <NativeSegmentedControl<'sqlite' | 'mysql'>
                label="数据库模式"
                value={dbConfig.driver ?? 'sqlite'}
                onChange={(driver) => onDbConfigChange({
                  driver,
                  path: dbConfig.path || 'server-data/random-token-studio.sqlite3',
                  port: driver === 'mysql' ? dbConfig.port || 3306 : 0,
                })}
                options={[
                  { value: 'sqlite', label: '本地 SQLite' },
                  { value: 'mysql', label: '服务 MySQL' },
                ]}
              />
              )}

              {databaseConfigLocked ? null : (
              <div className="form-grid mysql-grid">
                {dbConfig.driver === 'sqlite' ? (
                  <label className="wide">
                    <span>数据文件</span>
                    <NativeTextField
                      value={dbConfig.path ?? ''}
                      readOnly={databaseConfigLocked}
                      onChange={(event) => onDbConfigChange({ path: event.target.value })}
                    />
                  </label>
                ) : (
                  <>
                <label>
                  <span>主机</span>
                  <NativeTextField
                    value={dbConfig.host}
                    readOnly={databaseConfigLocked}
                    onChange={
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
                    readOnly={databaseConfigLocked}
                    onChange={
                      (event) => onDbConfigChange({ port: Number(event.target.value) })}
                  />
                </label>
                <label>
                  <span>用户</span>
                  <NativeTextField
                    value={dbConfig.user}
                    readOnly={databaseConfigLocked}
                    onChange={
                      (event) => onDbConfigChange({ user: event.target.value })}
                  />
                </label>
                <label>
                  <span>密码</span>
                  <NativeTextField
                    type="password"
                    value={databaseConfigLocked ? '' : dbConfig.password}
                    placeholder={databaseConfigLocked ? '由服务端保管' : undefined}
                    readOnly={databaseConfigLocked}
                    onChange={
                      (event) => onDbConfigChange({ password: event.target.value })}
                  />
                </label>
                <label className="wide">
                  <span>数据库</span>
                  <NativeTextField
                    value={dbConfig.database}
                    readOnly={databaseConfigLocked}
                    onChange={
                      (event) => onDbConfigChange({ database: event.target.value })}
                  />
                </label>
                  </>
                )}
              </div>
              )}

              {databaseConfigLocked ? null : (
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
                  <div className="db-profile-list" aria-label="数据库配置档案">
                    {dbProfiles.map((profile) => (
                      <div className="db-profile-row" key={profile.id}>
                        <span>
                          <strong>{profile.name}</strong>
                          <small>{profile.config.driver === 'sqlite' ? profile.config.path : `${profile.config.host}:${profile.config.port}/${profile.config.database}`}</small>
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
              )}

              {databaseConfigLocked ? null : (
              <div className="button-row stretch system-settings-actions">
                <NativeButton className="native-action-button" onClick={() => runUiAction(onTestDb)} disabled={busy}>
                  <RefreshCw size={17} />
                  <span>测试</span>
                </NativeButton>
                <NativeButton className="native-action-button primary" onClick={() => runUiAction(onInitializeDb)} disabled={busy}>
                  <Database size={17} />
                  <span>保存并初始化</span>
                </NativeButton>
              </div>
              )}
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
                      <small>{browserAddress}{/localhost|127\.0\.0\.1/.test(browserAddress) ? ' · 手机请改用电脑的局域网地址' : ''}</small>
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

              </>
            ) : (
              <div className="system-settings-advanced-content">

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
              onApplyScenePackage={onApplyScenePackage}
              onApplyTemplate={onApplyConfigTemplate}
              onCopyTemplate={onCopyConfigTemplate}
              onDeleteTemplate={onDeleteConfigTemplate}
              onRefreshTemplates={onRefreshConfigTemplates}
              onSaveCurrentTemplate={onSaveCurrentConfigTemplate}
              onSaveScenePackage={onSaveScenePackage}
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

            <ReleaseCenterPanel
              busy={busy || !statusOk}
              currentVersion={opsStatus?.version?.current}
            />

            <section className="system-settings-card system-settings-data-card">
              <div className="system-settings-card-head">
                <span className="eyebrow">数据</span>
                <strong>数据范围与访问</strong>
                <small>统一管理内容、学习记录与应用设置的存储状态。</small>
              </div>

              <div className="schema-box">
                <FileText size={18} />
                <span>
                  素材与媒体、生成历史、复习计划、语录及应用设置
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
            )}
          </div>

          {settingsLevel === 'advanced' ? (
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
              backupTask={automationTasks.backup}
              onExportBackup={onExportBackup}
              onImportBackup={onImportBackup}
              onUpdateBackupTask={(patch) => onUpdateAutomationTask('backup', patch)}
              onRunBackupTask={() => onRunAutomationTask('backup')}
              onManagedBackupRestored={onManagedBackupRestored}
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
          ) : null}
        </div>
      </div>
    </section>
      {connectionInfoOpen ? <NativeDialog className="workspace-form-dialog connection-info-dialog" overlayClassName="workspace-form-dialog-overlay" label="数据连接" title="数据连接" onClose={() => setConnectionInfoOpen(false)} footer={<NativeButton variant="primary" onClick={() => setConnectionInfoOpen(false)}>完成</NativeButton>}>
        <div className="dialog-form-fields">
          <label><span>数据存储</span><NativeTextField readOnly aria-description={statusOk ? '已连接' : '连接未就绪'} value={dbConfig.driver === 'mysql' ? 'MySQL 服务数据库' : '本地SQLite'} /></label>
          <label><span>共享服务</span><NativeTextField readOnly value={browserMode ? browserAddress : '未启用'} /></label>
          <p className="workspace-dialog-note"><img src={connectionNoteIcon} width={14} height={14} alt="" />{databaseConfigLocked ? '当前连接由服务维护。' : '本地使用无需配置服务。启用共享后再填写连接信息。'}</p>
          {!statusOk ? <p className="helper-text" role="status">连接未就绪，请在设置中检查数据连接。</p> : null}
        </div>
      </NativeDialog> : null}
    </DialogPortal>
  )
}