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
})
