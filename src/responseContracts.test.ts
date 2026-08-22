import { describe, expect, it } from 'vitest'
import { validateCommandResponse } from './responseContracts'

// 中文注释：构造满足 AppData 契约的最小响应体，深层字段由消费方规整，这里只覆盖顶层结构。
function validAppDataBody() {
  return {
    dbConfig: { driver: 'sqlite' },
    status: { ok: true, message: '' },
    settings: {},
    groups: [{ id: 1, name: '默认素材库' }],
    activeGroupId: null,
    items: [{ id: 10, groupId: 1, value: '第一' }],
    history: [],
    presets: [],
    quoteGroups: [],
    quoteItems: [],
    memory: { summary: null, dueReviews: [], upcomingReviews: [] },
  }
}

describe('core command response contracts', () => {
  it('returns registered responses unchanged when the contract passes', () => {
    const body = validAppDataBody()

    expect(validateCommandResponse('load_app_data', body)).toBe(body)
    expect(validateCommandResponse('initialize_database', body)).toBe(body)
    expect(validateCommandResponse('save_app_settings', body)).toBe(body)
    expect(validateCommandResponse('save_app_settings', { message: '设置已保存', data: body })).toEqual({
      message: '设置已保存',
      data: body,
    })
    expect(validateCommandResponse('save_app_settings', {
      message: '设置已保存',
      response: { mode: 'invalidation' },
    })).toEqual({
      message: '设置已保存',
      response: { mode: 'invalidation' },
    })
  })

  it('passes through unregistered commands without validation', () => {
    const body = { anything: 'goes' }

    expect(validateCommandResponse('save_generation_history', body)).toBe(body)
    expect(validateCommandResponse('unknown_command', null)).toBe(null)
  })

  it('validates incremental application resource responses', () => {
    const body = {
      resources: { tags: { tagStats: [] } },
      versions: { tags: 7 },
    }

    expect(validateCommandResponse('load_app_resources', body)).toBe(body)
    expect(() => validateCommandResponse('load_app_resources', { resources: [] }))
      .toThrowError(/load_app_resources.*resources/)
    expect(() => validateCommandResponse('load_app_resources', { resources: {}, versions: [] }))
      .toThrowError(/load_app_resources.*versions/)
  })

  it('validates material detail responses before the viewer consumes them', () => {
    const body = {
      item: { id: 7, groupId: 2, itemType: 'text', value: '正文' },
      assets: [{ id: 9, itemId: 7, fileName: 'image.png', mimeType: 'image/png' }],
      sourceArtifact: null,
    }

    expect(validateCommandResponse('get_material_detail', body)).toBe(body)
    expect(validateCommandResponse('get_material_detail', {
      ...body,
      relationSummary: { outgoingCount: 1, incomingCount: 0, total: 1 },
    })).toEqual({
      ...body,
      relationSummary: { outgoingCount: 1, incomingCount: 0, total: 1 },
    })
    expect(() => validateCommandResponse('get_material_detail', { ...body, item: { id: 7 } }))
      .toThrowError(/get_material_detail.*item/)
    expect(() => validateCommandResponse('get_material_detail', { ...body, assets: [{ id: 9 }] }, 'detail-1'))
      .toThrowError(/get_material_detail.*assets.*detail-1/)
    expect(() => validateCommandResponse('get_material_detail', { ...body, sourceArtifact: {} }))
      .toThrowError(/get_material_detail.*sourceArtifact/)
  })

  it('rejects malformed core responses with command, field and request id', () => {
    expect(() => validateCommandResponse('load_app_data', null, 'req-1'))
      .toThrowError(/load_app_data.*整体结构.*req-1/)
    const missingItems = { ...validAppDataBody(), items: undefined }
    expect(() => validateCommandResponse('load_app_data', missingItems)).toThrowError(/items/)
    const badGroupEntry = { ...validAppDataBody(), groups: [{ id: 'x' }] }
    expect(() => validateCommandResponse('load_app_data', badGroupEntry)).toThrowError(/groups/)
    const badActiveGroup = { ...validAppDataBody(), activeGroupId: 'first' }
    expect(() => validateCommandResponse('load_app_data', badActiveGroup)).toThrowError(/activeGroupId/)
    const badCategories = { ...validAppDataBody(), categories: 'none' }
    expect(() => validateCommandResponse('load_app_data', badCategories)).toThrowError(/categories/)
  })

  it('accepts optional fields when they are absent or well-formed', () => {
    const withOptional = {
      ...validAppDataBody(),
      categories: [],
      materialPage: { total: 0, limit: 200, offset: 0, hasMore: false },
      historyPage: { total: 0, limit: 50, offset: 0, hasMore: false },
    }

    expect(validateCommandResponse('load_app_data', withOptional)).toBe(withOptional)
  })

  it('validates timer state and paged history before rendering the toolbar', () => {
    const record = {
      id: 1,
      revision: 1,
      clientSessionId: 'timer-session:test',
      completionPolicy: 'manual',
      mode: 'countup',
      name: '整理素材',
      note: '',
      status: 'completed',
      targetDurationMs: 60_000,
      accumulatedMs: 1_000,
      runningSinceMs: null,
      pausedSinceMs: null,
      startedAtMs: 1,
      endedAtMs: 1_001,
    }
    const state = {
      activeSession: record,
      preferences: { hapticsEnabled: false, notificationsEnabled: false, soundEnabled: false },
      recentRecords: [],
      serverNowMs: 1_000,
    }
    const page = {
      items: [record], total: 1, limit: 50, offset: 0, hasMore: false,
      summary: { cancelledCount: 0, completedCount: 1, countdownCount: 0, countupCount: 1, openEndedCount: 0, totalDurationMs: 1_000 },
    }

    expect(validateCommandResponse('load_timer_state', state)).toBe(state)
    expect(validateCommandResponse('list_timer_records', page)).toBe(page)
    expect(() => validateCommandResponse('load_timer_state', { ...state, serverNowMs: 'now' }))
      .toThrowError(/load_timer_state.*serverNowMs/)
    expect(() => validateCommandResponse('list_timer_records', { ...page, items: [{}] }))
      .toThrowError(/list_timer_records.*items/)
  })

  it('validates independent action counter responses', () => {
    const state = {
      scopeType: 'global', scopeKey: 'topbar', note: '', actionWords: ['点击', '踩'],
      effectPreset: 'float', animationEnabled: true, hapticEnabled: false, clickCount: 4,
      lastClickedAtMs: null, configRevision: 1, counterEpoch: 1, createdAtMs: 1, updatedAtMs: 2,
    }
    expect(validateCommandResponse('load_action_counter', state)).toBe(state)
    expect(validateCommandResponse('increment_action_counter', state)).toBe(state)
    expect(() => validateCommandResponse('load_action_counter', { ...state, actionWords: '点击' }))
      .toThrowError(/load_action_counter.*actionWords/)
    expect(() => validateCommandResponse('reset_action_counter', { ...state, counterEpoch: 0 }))
      .toThrowError(/reset_action_counter.*counterEpoch/)
  })
})
