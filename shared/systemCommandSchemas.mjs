import {
  MAX_TEXT_LENGTH,
  allowedValue,
  booleanValue,
  boundedInteger,
  emptyPayload,
  nullablePositiveInteger,
  objectOrEmpty,
  optionalString,
  optionalText,
  plainObject,
  requiredString,
  requiredText,
  stringArray,
  validateIdPayload,
} from './commandSchemaUtils.mjs'

const CONFIG_TEMPLATE_TYPES = new Set(['scene', 'random', 'display', 'import', 'learning'])
const ACCESS_SESSION_REVOKE_MODES = new Set(['others', 'session'])
const DB_DRIVERS = new Set(['sqlite', 'mysql'])
const MATERIAL_GROUP_MOVE_POSITIONS = new Set(['before', 'after'])
const MATERIAL_GROUP_ORDER_ACTIONS = ['materialGroupOrderMove', 'materialGroupPinChange', 'materialGroupOrderRemove']

function validateDbConfigPayload(payload) {
  const source = plainObject(payload)
  const config = plainObject(source.config, '数据库配置')
  const driver = allowedValue(config.driver, DB_DRIVERS, '数据库驱动', 'sqlite')
  if (driver === 'sqlite') {
    return {
      ...source,
      config: {
        ...config,
        driver,
        path: requiredString(config.path, 'SQLite 数据文件', 1000),
        host: '',
        port: 0,
        user: '',
        password: '',
        database: optionalString(config.database, '数据库名称', 120) ?? 'random_token_studio',
      },
    }
  }
  return {
    ...source,
    config: {
      ...config,
      driver,
      path: optionalString(config.path, 'SQLite 数据文件', 1000) ?? '',
      host: requiredString(config.host, '数据库地址', 200),
      port: boundedInteger(config.port, '数据库端口', 1, 65535, 3306),
      user: requiredString(config.user, '数据库账号', 120),
      password: optionalText(config.password, '数据库密码', 1000) ?? '',
      database: requiredString(config.database, '数据库名称', 120),
    },
  }
}

function validateAppSettingsPayload(payload) {
  const source = plainObject(payload)
  const settings = objectOrEmpty(source.settings, '应用设置')
  const partial = booleanValue(source.partial, '局部设置更新', false)
  const actions = MATERIAL_GROUP_ORDER_ACTIONS.filter((key) => Object.hasOwn(settings, key))
  if (!actions.length) return { ...source, settings, partial }
  if (!partial) throw new Error('素材库排序只能通过局部设置更新')
  if (actions.length > 1) throw new Error('每次只能提交一个素材库排序操作')
  const [action] = actions
  const change = plainObject(settings[action], '素材库排序')
  if (action !== 'materialGroupOrderMove') {
    const groupId = boundedInteger(change.groupId, '素材库 ID', 1, Number.MAX_SAFE_INTEGER, 0)
    const update = action === 'materialGroupPinChange' ? { groupId, pinned: booleanValue(change.pinned, '素材库置顶') } : { groupId }
    return { ...source, partial, settings: { ...settings, [action]: update } }
  }
  const materialGroupOrderMove = {
    sourceId: boundedInteger(change.sourceId, '来源素材库', 1, Number.MAX_SAFE_INTEGER, 0),
    targetId: boundedInteger(change.targetId, '目标素材库', 1, Number.MAX_SAFE_INTEGER, 0),
    position: allowedValue(change.position, MATERIAL_GROUP_MOVE_POSITIONS, '排序位置'),
    globalPinnedOrder: booleanValue(change.globalPinnedOrder, '置顶快捷顺序', false),
  }
  return { ...source, partial, settings: { ...settings, materialGroupOrderMove } }
}

function validateAccessPassword(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    password: requiredText(source.password, '访问密码', 1000),
  }
}

function validateRevokeAccessSessions(payload) {
  const source = plainObject(payload)
  const mode = allowedValue(source.mode, ACCESS_SESSION_REVOKE_MODES, '会话操作', 'others')
  return {
    ...source,
    mode,
    sessionId: mode === 'session' ? requiredString(source.sessionId, '会话 ID', 120) : optionalString(source.sessionId, '会话 ID', 120),
  }
}

function validateAccessMode(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    readOnly: booleanValue(source.readOnly, '只读访问模式', false),
  }
}

function validateBookmarkSave(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    title: optionalString(source.title, '网页标题', 180) ?? '',
    url: optionalString(source.url, '网页地址', 2048) ?? '',
    selection: optionalText(source.selection, '网页选中文本', MAX_TEXT_LENGTH) ?? '',
    text: optionalText(source.text, '网页正文', MAX_TEXT_LENGTH) ?? '',
    html: optionalText(source.html, '网页 HTML', MAX_TEXT_LENGTH) ?? '',
    tags: source.tags === undefined ? ['web'] : stringArray(source.tags, '网页标签', 20),
    groupId: nullablePositiveInteger(source.groupId, '素材库 ID'),
  }
}

function validateFetchWebDocument(payload) {
  const source = plainObject(payload)
  return {
    url: requiredString(source.url, '网页地址', 2048),
  }
}

function validateConfigTemplate(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    templateType: allowedValue(source.templateType, CONFIG_TEMPLATE_TYPES, '模板类型', 'random'),
    name: requiredString(source.name, '模板名称', 120),
    description: optionalText(source.description, '模板说明', 1000) ?? null,
    config: objectOrEmpty(source.config, '模板配置'),
    sourceGroupId: nullablePositiveInteger(source.sourceGroupId, '来源素材库 ID'),
  }
}

function validateApplyConfigTemplate(payload) {
  const source = validateIdPayload(payload, 'id', '模板 ID')
  return {
    ...source,
    targetGroupId: nullablePositiveInteger(source.targetGroupId, '目标素材库 ID'),
    groupId: nullablePositiveInteger(source.groupId, '当前素材库 ID'),
  }
}

function validateExportTextFile(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    fileName: requiredString(source.fileName, '文件名', 240),
    content: optionalText(source.content, '文件内容', Number.MAX_SAFE_INTEGER) ?? '',
  }
}

function validateDataDiagnostics(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    duplicateLimit: boundedInteger(source.duplicateLimit, '重复项数量', 1, 1000, 40),
  }
}

function validateCreateBackup(payload) {
  const source = plainObject(payload)
  const label = optionalString(source.label, '备份名称', 120)
  return label ? { label } : {}
}

function validateRestoreBackup(payload) {
  const source = plainObject(payload)
  return {
    ...source,
    backup: objectOrEmpty(source.backup, '备份数据'),
  }
}

export const SYSTEM_COMMAND_PAYLOAD_SCHEMAS = {
  access_status: emptyPayload,
  apply_config_template: validateApplyConfigTemplate,
  bookmark_save: validateBookmarkSave,
  copy_config_template: (payload) => validateIdPayload(payload, 'id', '模板 ID'),
  create_backup: validateCreateBackup,
  delete_config_template: (payload) => validateIdPayload(payload, 'id', '模板 ID'),
  export_diagnostic_bundle: emptyPayload,
  export_text_file: validateExportTextFile,
  fetch_web_document: validateFetchWebDocument,
  import_text_file: emptyPayload,
  initialize_database: validateDbConfigPayload,
  issue_api_token: emptyPayload,
  load_access_audit: emptyPayload,
  load_config_templates: emptyPayload,
  load_data_diagnostics: validateDataDiagnostics,
  restore_backup: validateRestoreBackup,
  revoke_access_sessions: validateRevokeAccessSessions,
  run_media_consistency_check: emptyPayload,
  save_access_mode: validateAccessMode,
  save_app_settings: validateAppSettingsPayload,
  save_config_template: validateConfigTemplate,
  test_connection: validateDbConfigPayload,
  verify_access: validateAccessPassword,
}
