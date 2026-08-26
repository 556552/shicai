import { describe, expect, it } from 'vitest'
import {
  BACKEND_COMMAND_NAMES,
  BROWSER_COMMAND_NAMES,
  FRONTEND_COMMAND_NAMES,
  INVALIDATION_RESPONSE_BACKEND_COMMAND_NAMES,
  RETRYABLE_BACKEND_COMMAND_NAMES,
  TAURI_COMMAND_NAMES,
  isBackendCommandName,
} from './contracts/generatedCommands'
import { commandHasSharedSchema, validateCommandPayload } from '../shared/commandSchemas.mjs'

describe('command contracts', () => {
  it('keeps every frontend command registered by at least one backend runtime', () => {
    const runtimeCommands = new Set<string>([...BROWSER_COMMAND_NAMES, ...TAURI_COMMAND_NAMES])
    const missing = FRONTEND_COMMAND_NAMES.filter((command) => !runtimeCommands.has(command))

    expect(missing).toEqual([])
  })

  it('keeps retryable commands inside the generated backend command union', () => {
    const commandSet = new Set<string>(BACKEND_COMMAND_NAMES)

    expect(RETRYABLE_BACKEND_COMMAND_NAMES).toEqual(expect.arrayContaining([
      'load_app_data',
      'global_search',
      'generate_random_selection',
      'get_material_detail',
    ]))
    expect(RETRYABLE_BACKEND_COMMAND_NAMES.every((command) => commandSet.has(command))).toBe(true)
    expect(isBackendCommandName('load_app_data')).toBe(true)
    expect(isBackendCommandName('missing_command')).toBe(false)
  })

  it('keeps target-switching mutations on full AppData responses', () => {
    const invalidationCommands = new Set<string>(INVALIDATION_RESPONSE_BACKEND_COMMAND_NAMES)

    expect(['copy_group', 'merge_groups', 'move_items_to_new_group'].filter((command) =>
      invalidationCommands.has(command))).toEqual([])
    expect(['add_items', 'add_complex_items', 'add_quotes', 'create_group'].filter((command) =>
      invalidationCommands.has(command))).toEqual([])
    expect([
      'clear_history',
      'delete_history',
      'rate_memory_review',
      'update_memory_plan_note',
      'update_memory_review_status',
      'adjust_memory_weights',
      'apply_config_template',
      'snooze_memory_reminders',
      'delete_tag',
      'delete_quote_group',
      'save_preset',
      'update_complex_item',
      'backfill_memory_plans',
      'sync_memory_cards',
      'undo_last_memory_review',
      'resolve_memory_card_snapshot',
      'rollback_import_session',
    ].every((command) => invalidationCommands.has(command))).toBe(true)
  })

  it('keeps every frontend command covered by a shared payload schema', () => {
    const missing = FRONTEND_COMMAND_NAMES.filter((command) => !commandHasSharedSchema(command))

    expect(missing).toEqual([])
  })

  it('validates shared command payload schemas on both client and server paths', () => {
    expect(commandHasSharedSchema('generate_random_selection')).toBe(true)
    expect(commandHasSharedSchema('load_material_page')).toBe(true)
    expect(validateCommandPayload('generate_random_selection', {
      groupId: 3,
      rule: {
        count: 2,
        allowRepeat: false,
        filters: { tags: ['vip'], itemTypes: ['image'], groupIds: [3] },
      },
    })).toMatchObject({
      groupId: 3,
      rule: {
        count: 2,
        allowRepeat: false,
        filters: { tags: ['vip'], itemTypes: ['image'], groupIds: [3] },
      },
    })
    expect(validateCommandPayload('generate_random_selection', {
      candidates: [{
        id: 'section-1',
        value: '第一段',
        weight: 1,
        enabled: true,
        uniqueKey: 'section-1',
        itemType: 'text',
        item: { id: 'section-1' },
      }],
      compact: true,
      rule: { count: 200, allowRepeat: true, weightMode: 'equal', engine: 'server' },
    })).toMatchObject({
      compact: true,
      candidates: [{ id: 'section-1', value: '第一段', item: { id: 'section-1' } }],
      rule: { count: 200, allowRepeat: true, weightMode: 'equal' },
    })
    expect(() => validateCommandPayload('generate_random_selection', { rule: { count: 100_001 } })).toThrow(/生成数量/)
    expect(() => validateCommandPayload('record_display_observation', {
      eventType: 'bad',
      itemKey: 'item',
      kind: 'plain',
      preferredMode: 'card',
    })).toThrow(/展示事件类型/)
  })

  it('validates shared query command schemas', () => {
    expect(validateCommandPayload('load_app_resources', {
      resources: ['materials', 'tags', 'materials'],
      versions: { materials: 12, tags: 4, history: 99 },
      groupId: 2,
      includeMaterialPage: false,
      materialQuery: { groupId: 2, limit: 80 },
      historyQuery: { groupFilter: 'current', limit: 30 },
    })).toMatchObject({
      resources: ['materials', 'tags'],
      versions: { materials: 12, tags: 4 },
      groupId: 2,
      includeMaterialPage: false,
      includeCatalog: true,
      includeDisplayFeedback: true,
      materialQuery: { groupId: 2, limit: 80, offset: 0 },
      historyQuery: { groupFilter: 'current', limit: 30, offset: 0 },
    })
    expect(validateCommandPayload('load_app_resources', {
      resources: ['materials'],
      includeCatalog: false,
      includeDisplayFeedback: false,
    })).toMatchObject({
      includeCatalog: false,
      includeDisplayFeedback: false,
      includeMaterialPage: true,
    })
    expect(() => validateCommandPayload('load_app_resources', { resources: [] })).toThrow(/应用资源不能为空/)
    expect(() => validateCommandPayload('load_app_resources', { resources: ['operations'] })).toThrow(/应用资源不支持/)
    expect(validateCommandPayload('load_items_for_groups', {
      groupIds: [2],
      includeDisabled: true,
    })).toMatchObject({
      groupIds: [2],
      includeDisabled: true,
    })
    expect(validateCommandPayload('global_search', { query: 'tag:vip', limit: 5, mode: 'hybrid' })).toMatchObject({
      query: 'tag:vip',
      limit: 5,
      mode: 'hybrid',
    })
    expect(validateCommandPayload('load_search_index_status', {})).toEqual({})
    expect(validateCommandPayload('rebuild_search_index', {})).toEqual({})
    expect(validateCommandPayload('load_material_page', { groupId: 2 })).toMatchObject({
      sortMode: 'created_desc',
    })
    expect(validateCommandPayload('load_material_page', {
      groupId: 2,
      searchTerm: '图片',
      statusFilter: 'enabled',
      typeFilter: 'image',
      weightFilter: 'all',
      tagFilter: '封面',
      sortMode: 'updated_desc',
      customFieldFilters: [{ fieldId: 'difficulty', operator: 'eq', value: '困难' }],
      customFieldSort: { fieldId: 'minutes', direction: 'desc' },
    })).toMatchObject({
      groupId: 2,
      limit: 120,
      offset: 0,
      customFieldSort: { fieldId: 'minutes', direction: 'desc' },
    })
    expect(validateCommandPayload('load_material_versions', {
      targetType: 'material_item',
      targetId: '9',
      limit: 20,
    })).toMatchObject({
      targetId: 9,
      limit: 20,
    })
    expect(() => validateCommandPayload('load_material_page', {
      statusFilter: 'bad',
    })).toThrow(/素材状态/)
    expect(() => validateCommandPayload('global_search', { limit: 1000 })).toThrow(/搜索数量/)
    expect(() => validateCommandPayload('global_search', { mode: 'unknown' })).toThrow(/搜索模式/)
  })

  it('validates shared material mutation schemas', () => {
    expect(commandHasSharedSchema('create_group')).toBe(true)
    expect(commandHasSharedSchema('create_material_category')).toBe(true)
    expect(commandHasSharedSchema('assign_groups_to_category')).toBe(true)
    expect(commandHasSharedSchema('batch_update_items')).toBe(true)
    expect(validateCommandPayload('save_group_field_schema', {
      id: 2,
      fieldSchema: { fields: [{ id: 'difficulty', name: '难度', type: 'single_select', options: ['简单', '困难'] }] },
    })).toMatchObject({ id: 2, fieldSchema: { version: 1, fields: [{ id: 'difficulty', name: '难度' }] } })
    expect(validateCommandPayload('add_items_with_fields', {
      groupId: 2,
      entries: [{ value: '题目', customFields: { difficulty: '困难' } }],
    })).toMatchObject({ groupId: 2, entries: [{ value: '题目', customFields: { difficulty: '困难' } }] })
    expect(validateCommandPayload('rename_group', { id: '2', name: '  重要素材  ' })).toMatchObject({
      id: 2,
      name: '重要素材',
    })
    expect(validateCommandPayload('batch_update_items', {
      ids: ['3', 4],
      enabled: 'false',
      groupId: '',
    })).toMatchObject({
      ids: [3, 4],
      enabled: false,
      groupId: null,
    })
    expect(validateCommandPayload('update_item', {
      id: '7',
      value: 'A',
      enabled: '1',
      weight: 1_000_001,
    })).toMatchObject({
      id: 7,
      enabled: true,
      weight: 1_000_000,
    })
    expect(validateCommandPayload('update_item', {
      id: 7,
      value: '  A\r\n\tB  ',
      enabled: true,
      weight: 1,
    }).value).toBe('  A\r\n\tB  ')
    const sourceArtifact = {
      schemaVersion: 1,
      sourceKind: 'clipboard',
      captureMode: 'paste-event',
      capturedAt: '2026-08-10T00:00:00.000Z',
      primaryMimeType: 'text/plain',
      parts: [{ mimeType: 'text/plain', role: 'original', encoding: 'utf-16le-code-units', dataBase64: 'QQA=', byteLength: 2, sha256: '' }],
      files: [],
    }
    expect(validateCommandPayload('upsert_import_items', {
      sessionId: 3,
      items: [{ clientItemId: 'item-1', targetGroupId: 2, text: '  A  ', sourceArtifact }],
    })).toMatchObject({ items: [{ text: '  A  ', sourceArtifact }] })
    expect(validateCommandPayload('batch_replace_items', {
      ids: [8],
      groupId: null,
      findText: 'A',
      replaceText: '  ',
    })).toMatchObject({
      replaceText: '  ',
    })
    expect(() => validateCommandPayload('create_group', { name: '' })).toThrow(/素材库名称/)
    expect(validateCommandPayload('assign_groups_to_category', {
      groupIds: ['2', 3],
      categoryId: '',
    })).toMatchObject({ groupIds: [2, 3], categoryId: null })
    expect(() => validateCommandPayload('create_material_category', { name: '' })).toThrow(/大类名称/)
    expect(validateCommandPayload('create_material_category', { name: '项目', parentId: '8' })).toMatchObject({
      name: '项目', parentId: 8,
    })
    expect(validateCommandPayload('move_material_category', { id: 8, parentId: null, beforeCategoryId: 9 })).toMatchObject({
      id: 8, parentId: null, beforeCategoryId: 9,
    })
    expect(validateCommandPayload('delete_material_category', { id: 8, strategy: 'subtree', targetCategoryId: null })).toMatchObject({
      id: 8, strategy: 'subtree', targetCategoryId: null,
    })
    expect(() => validateCommandPayload('batch_delete_items', { ids: [] })).toThrow(/素材列表/)
    expect(validateCommandPayload('add_items', {
      groupId: 2,
      rawText: 'A',
      requestId: 'offline-material-1',
    })).toMatchObject({ requestId: 'offline-material-1' })
    expect(() => validateCommandPayload('add_items', {
      groupId: 2,
      rawText: 'A',
      requestId: 'bad id',
    })).toThrow(/请求编号/)
  })

  it('validates shared quote, history, memory, and background schemas', () => {
    expect(commandHasSharedSchema('update_quote')).toBe(true)
    expect(validateCommandPayload('increment_action_counter', {
      scopeType: 'global', scopeKey: 'topbar', delta: 12,
      expectedCounterEpoch: 1, requestId: 'action-counter:test',
    })).toMatchObject({ scopeType: 'global', scopeKey: 'topbar', delta: 12 })
    expect(() => validateCommandPayload('save_action_counter_config', {
      scopeType: 'global', scopeKey: 'topbar', actionWords: [],
      expectedConfigRevision: 0, requestId: 'action-config:test',
    })).toThrow(/动作词/)
    expect(commandHasSharedSchema('save_generation_history')).toBe(true)
    expect(commandHasSharedSchema('rate_memory_review')).toBe(true)
    expect(validateCommandPayload('update_quote', {
      id: '5',
      value: '  保留空格  ',
      enabled: 'true',
      weight: 2.3456,
      pinned: '0',
      materialGroupId: '',
    })).toMatchObject({
      id: 5,
      value: '  保留空格  ',
      enabled: true,
      weight: 2.346,
      pinned: false,
      materialGroupId: null,
    })
    expect(validateCommandPayload('add_quotes', {
      groupId: 3,
      rawText: '语录',
      materialGroupId: 2,
      requestId: 'offline-quote-1',
    })).toMatchObject({ requestId: 'offline-quote-1' })
    expect(validateCommandPayload('save_generation_history', {
      groupId: null,
      countRequested: '3',
      allowRepeat: false,
      outputFormat: 'template',
      includeIndex: '1',
      result: '  A\nB  ',
      resultItemIds: ['1', 2],
      resultMeta: null,
      ruleSnapshot: { count: 3 },
    })).toMatchObject({
      countRequested: 3,
      includeIndex: true,
      result: '  A\nB  ',
      resultItemIds: [1, 2],
      resultMeta: null,
    })
    expect(validateCommandPayload('rate_memory_review', {
      id: 9,
      rating: 'again',
      requestId: 'review-1',
      groupId: '2',
    })).toMatchObject({
      rating: 'again',
      groupId: 2,
    })
    expect(validateCommandPayload('update_background_asset', {
      id: 4,
      title: ' 背景 ',
      enabled: 'false',
      weight: -1,
      tags: [' 展示 '],
    })).toMatchObject({
      title: '背景',
      enabled: false,
      weight: 0,
      tags: ['展示'],
    })
    expect(validateCommandPayload('update_background_asset', { id: 4, title: '背景' })).not.toHaveProperty('effectBeat')
    expect(validateCommandPayload('update_background_asset', {
      id: 4,
      effectBeat: 3,
      effectScene: 'Swing',
    })).toMatchObject({
      effectBeat: 3,
      effectScene: 'swing',
    })
    expect(validateCommandPayload('update_background_asset', { id: 4, effectBeat: null })).toMatchObject({
      effectBeat: null,
    })
    expect(validateCommandPayload('list_background_assets', { effectFilter: 'bound' })).toMatchObject({
      effectFilter: 'bound',
    })
    expect(() => validateCommandPayload('save_generation_history', {
      countRequested: 1,
      allowRepeat: true,
      outputFormat: 'bad',
      includeIndex: false,
      result: 'A',
      resultItemIds: [],
    })).toThrow(/输出格式/)
    expect(() => validateCommandPayload('rate_memory_review', {
      id: 1,
      rating: 'bad',
      requestId: 'review-1',
    })).toThrow(/记忆反馈/)
  })

  it('validates access, import, tag, and empty command schemas', () => {
    expect(validateCommandPayload('access_status')).toEqual({})
    expect(() => validateCommandPayload('access_status', { extra: true })).toThrow(/不需要参数/)
    expect(validateCommandPayload('verify_access', { password: '  secret  ' })).toMatchObject({
      password: '  secret  ',
    })
    expect(validateCommandPayload('bookmark_save', {
      title: '  Example  ',
      url: 'https://example.com/page',
      text: '正文',
      tags: [' web '],
      groupId: '2',
    })).toMatchObject({
      title: 'Example',
      tags: ['web'],
      groupId: 2,
    })
    expect(() => validateCommandPayload('bookmark_save', {
      text: '正文',
      tags: Array.from({ length: 21 }, (_, index) => `tag-${index}`),
    })).toThrow(/网页标签/)
    expect(validateCommandPayload('cleanup_import_sessions', {
      statuses: ['completed', 'failed'],
      includeStaging: '0',
    })).toMatchObject({
      statuses: ['completed', 'failed'],
      includeStaging: false,
    })
    expect(validateCommandPayload('save_auto_tag_rule', {
      name: '重点规则',
      sourceType: 'material',
      matchMode: 'contains',
      pattern: '',
      targetTags: ['重点'],
      enabled: '1',
      priority: '10',
      groupId: null,
    })).toMatchObject({
      enabled: true,
      priority: 10,
      targetTags: ['重点'],
    })
    expect(validateCommandPayload('stage_import_item_asset', {
      sessionId: 2,
      clientItemId: 'item-1',
      assetIndex: 0,
      fileName: 'a.png',
      mimeType: 'image/png',
      dataBase64: 'abc',
    })).toMatchObject({
      sessionId: 2,
      assetIndex: 0,
    })
    expect(validateCommandPayload('update_import_session', {
      sessionId: 2,
      status: 'preparing',
      uploadedCount: 3,
    })).toMatchObject({ status: 'preparing', uploadedCount: 3 })
    expect(() => validateCommandPayload('update_import_session', {
      sessionId: 2,
      status: 'running',
    })).toThrow(/准备接口/)
    expect(validateCommandPayload('commit_import_session', {
      sessionId: 2,
      _queueWorkerId: 'spoofed-worker',
    })).not.toHaveProperty('_queueWorkerId')
    expect(() => validateCommandPayload('revoke_access_sessions', {
      mode: 'session',
    })).toThrow(/会话 ID/)
    expect(() => validateCommandPayload('cleanup_import_sessions', {
      statuses: ['bad'],
    })).toThrow(/导入状态/)
    expect(validateCommandPayload('start_timer', {
      clientSessionId: 'timer-session:12345678',
      completionPolicy: 'auto_finish',
      mode: 'countdown',
      name: '  整理素材  ',
      targetDurationMs: 1_500_000,
      requestId: 'timer-start:12345678',
    })).toMatchObject({ completionPolicy: 'auto_finish', mode: 'countdown', name: '整理素材', targetDurationMs: 1_500_000 })
    expect(validateCommandPayload('start_timer', {
      clientSessionId: 'timer-session:open-ended',
      mode: 'open_ended',
      name: '自由记录',
    })).toMatchObject({ mode: 'open_ended', targetDurationMs: null })
    expect(() => validateCommandPayload('start_timer', {
      clientSessionId: 'timer-session:missing-target',
      mode: 'countdown',
      name: '缺少时长',
    })).toThrow(/必须设置目标时长/)
    expect(() => validateCommandPayload('start_timer', {
      clientSessionId: 'timer-session:bad-open-ended',
      mode: 'open_ended',
      name: '错误无限计时',
      targetDurationMs: 60_000,
    })).toThrow(/不能设置目标时长/)
    expect(validateCommandPayload('list_timer_records', { status: 'completed' })).toMatchObject({
      limit: 50,
      mode: 'all',
      offset: 0,
      status: 'completed',
    })
    expect(() => validateCommandPayload('start_timer', { name: '没有编号' })).toThrow(/客户端计时编号/)
    expect(() => validateCommandPayload('list_timer_records', { status: 'running' })).toThrow(/计时状态/)
    expect(() => validateCommandPayload('start_timer', {
      clientSessionId: 'timer-session:bad-auto', completionPolicy: 'auto_finish', mode: 'countup', targetDurationMs: 60_000,
    })).toThrow(/只有倒计时/)
    expect(validateCommandPayload('save_timer_preferences', { soundEnabled: true })).toMatchObject({ soundEnabled: true })
    expect(() => validateCommandPayload('save_timer_preferences', {})).toThrow(/至少需要设置/)
  })

  it('accepts optional backup labels and save_preset count aliases', () => {
    expect(validateCommandPayload('create_backup')).toEqual({})
    expect(validateCommandPayload('create_backup', { label: '  晚间备份  ' })).toEqual({ label: '晚间备份' })
    expect(() => validateCommandPayload('create_backup', { label: 'x'.repeat(121) })).toThrow(/备份名称/)
    expect(validateCommandPayload('save_preset', {
      name: '晚霞',
      count: 8,
      allowRepeat: false,
      outputFormat: 'lines',
      includeIndex: false,
    })).toMatchObject({ name: '晚霞', countRequested: 8 })
    expect(validateCommandPayload('save_preset', {
      name: '晚霞',
      count: 8,
      countRequested: 3,
      allowRepeat: true,
      outputFormat: 'lines',
      includeIndex: false,
    })).toMatchObject({ countRequested: 3 })
  })
})
