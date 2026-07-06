import { describe, expect, it } from 'vitest'
import {
  BACKEND_COMMAND_NAMES,
  BROWSER_COMMAND_NAMES,
  FRONTEND_COMMAND_NAMES,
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
    ]))
    expect(RETRYABLE_BACKEND_COMMAND_NAMES.every((command) => commandSet.has(command))).toBe(true)
    expect(isBackendCommandName('load_app_data')).toBe(true)
    expect(isBackendCommandName('missing_command')).toBe(false)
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
    expect(() => validateCommandPayload('generate_random_selection', { rule: { count: 100_001 } })).toThrow(/生成数量/)
    expect(() => validateCommandPayload('record_display_observation', {
      eventType: 'bad',
      itemKey: 'item',
      kind: 'plain',
      preferredMode: 'card',
    })).toThrow(/展示事件类型/)
  })

  it('validates shared query command schemas', () => {
    expect(validateCommandPayload('global_search', { query: 'tag:vip', limit: 5 })).toMatchObject({
      query: 'tag:vip',
      limit: 5,
    })
    expect(validateCommandPayload('load_material_page', {
      groupId: 2,
      searchTerm: '图片',
      statusFilter: 'enabled',
      typeFilter: 'image',
      weightFilter: 'all',
      tagFilter: '封面',
      sortMode: 'updated_desc',
    })).toMatchObject({
      groupId: 2,
      limit: 120,
      offset: 0,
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
  })
})
