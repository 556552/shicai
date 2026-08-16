import { describe, expect, it } from 'vitest'
import {
  CHECK_IN_DEFINITIONS,
  FEEDBACK_DEFAULT_SETTINGS,
  activeFeedbackEvents,
  appendFeedbackEvent,
  feedbackConnectivityNoticeState,
  feedbackInsights,
  feedbackLoops,
  feedbackSummary,
  feedbackSummaryFromLoops,
  feedbackTimelineEvents,
  generationFollowUpAt,
  isFeedbackLoopDue,
  mergeFeedbackStates,
  latestFeedbackCheckIns,
  normalizeFeedbackState,
  pendingFeedbackLoops,
  syncedFeedbackEventIds,
  privacySafeSystemNotice,
  type FeedbackEvent,
  type FeedbackState,
} from './feedbackSystem'

const NOW = new Date('2026-07-30T08:00:00.000Z')

function event(
  id: string,
  phase: FeedbackEvent['phase'],
  value: string,
  options: Partial<FeedbackEvent> = {},
): FeedbackEvent {
  return {
    context: 'generation',
    createdAt: NOW.toISOString(),
    id,
    label: id,
    loopId: 'loop:1',
    phase,
    source: phase === 'outcome' ? 'system' : 'explicit',
    value,
    ...options,
  }
}

function state(events: FeedbackEvent[] = []): FeedbackState {
  return {
    events,
    settings: { ...FEEDBACK_DEFAULT_SETTINGS },
    version: 1,
  }
}

describe('feedback system', () => {
  it('reuses immutable event projections without changing their values', () => {
    const events = [
      event('intent', 'intent', 'learn'),
      event('outcome', 'outcome', 'generated'),
    ]
    const active = activeFeedbackEvents(events)
    const loops = feedbackLoops(events)

    expect(activeFeedbackEvents(events)).toBe(active)
    expect(feedbackLoops(events)).toBe(loops)
    expect(feedbackSummaryFromLoops(loops, NOW)).toEqual(feedbackSummary(events, NOW))
  })

  it('initializes synced event IDs with constant-time pending membership checks', () => {
    const events = [event('synced', 'intent', 'learn'), event('pending', 'outcome', 'generated')]
    expect(syncedFeedbackEventIds(events, ['pending'], true)).toEqual(new Set(['synced']))
    expect(syncedFeedbackEventIds(events, ['pending'], false)).toEqual(new Set())
  })

  it('normalizes settings, rejects malformed events, and applies retention', () => {
    const normalized = normalizeFeedbackState({
      settings: { enabled: false, retentionDays: 30 },
      events: [
        event('valid', 'outcome', 'generated'),
        { id: 'broken' },
        { ...event('expired', 'outcome', 'generated'), createdAt: '2025-01-01T00:00:00.000Z' },
      ],
    }, NOW)

    expect(normalized.settings.enabled).toBe(false)
    expect(normalized.settings.retentionDays).toBe(30)
    expect(normalized.events.map((item) => item.id)).toEqual(['valid'])
  })

  it('merges immutable local and remote events without losing offline feedback', () => {
    const local = state([event('local', 'reflection', 'partial')])
    local.settings.enabled = false
    const remote = state([event('remote', 'outcome', 'generated', { loopId: 'loop:remote' })])

    const merged = mergeFeedbackStates(local, remote, true, NOW)
    expect(new Set(merged.events.map((item) => item.id))).toEqual(new Set(['local', 'remote']))
    expect(merged.settings.enabled).toBe(true)
    expect(mergeFeedbackStates(local, remote, false, NOW).settings.enabled).toBe(false)
  })

  it('keeps restored remote events but fences local events older than a clear operation', () => {
    const local = state([
      event('local-before-clear', 'reflection', 'partial', { createdAt: '2026-07-30T07:00:00.000Z' }),
      event('local-after-clear', 'reflection', 'achieved', { createdAt: '2026-07-30T09:00:00.000Z' }),
    ])
    const remote = {
      ...state([event('restored-remote', 'reflection', 'achieved', {
        createdAt: '2026-07-20T08:00:00.000Z',
      })]),
      clearedAt: NOW.toISOString(),
    }

    const merged = mergeFeedbackStates(local, remote, true, new Date('2026-07-30T10:00:00.000Z'))
    expect(merged.events.map((item) => item.id)).toEqual(['restored-remote', 'local-after-clear'])
  })

  it('keeps adopted results pending until a real outcome is recorded', () => {
    const events = [
      event('intent', 'intent', 'learn'),
      event('outcome', 'outcome', 'generated'),
      event('assessment', 'assessment', 'adopted'),
    ]

    expect(pendingFeedbackLoops(events)).toHaveLength(1)
    const completed = [...events, event('reflection', 'reflection', 'achieved')]
    expect(pendingFeedbackLoops(completed)).toHaveLength(0)
    expect(feedbackLoops(completed)[0].closedAt).toBe(NOW.toISOString())
  })

  it('links feedback to history and only marks scheduled follow-ups due at the right time', () => {
    const followUpAt = generationFollowUpAt('adopted', NOW)
    const events = [
      event('intent', 'intent', 'learn'),
      event('outcome', 'outcome', 'generated'),
      event('history', 'action', 'history-linked', {
        meta: { historyCreatedAt: '2026-07-30 16:00:00', historyId: 42 },
        source: 'system',
      }),
      event('assessment', 'assessment', 'adopted', { meta: { followUpAt: followUpAt as string } }),
    ]
    const loop = feedbackLoops(events)[0]

    expect(loop.historyId).toBe(42)
    expect(loop.historyCreatedAt).toBe('2026-07-30 16:00:00')
    expect(isFeedbackLoopDue(loop, NOW)).toBe(false)
    expect(feedbackSummary(events, NOW)).toMatchObject({ dueCount: 0, pendingCount: 1, scheduledCount: 1 })
    expect(isFeedbackLoopDue(loop, new Date('2026-08-03T08:00:00.000Z'))).toBe(true)
  })

  it('closes irrelevant and cancelled loops without creating follow-up debt', () => {
    const irrelevant = [
      event('intent', 'intent', 'decide'),
      event('outcome', 'outcome', 'generated'),
      event('assessment', 'assessment', 'irrelevant', { reason: 'scope' }),
    ]
    const cancelled = [
      event('cancel-intent', 'intent', 'create', { loopId: 'loop:2' }),
      event('cancel-outcome', 'outcome', 'cancelled', { loopId: 'loop:2' }),
    ]
    const events = [...irrelevant, ...cancelled]

    expect(pendingFeedbackLoops(events)).toHaveLength(0)
    expect(feedbackSummary(events, NOW).closureRate).toBe(1)
  })

  it('keeps the latest check-in visible with a configured response and optional action', () => {
    const older = event('work-progressing', 'reflection', 'progressing', {
      context: 'work',
      createdAt: '2026-07-30T07:00:00.000Z',
      loopId: 'check-in:work:1',
      meta: { checkIn: true },
    })
    const latest = event('work-blocked', 'reflection', 'blocked', {
      context: 'work',
      loopId: 'check-in:work:2',
      meta: { checkIn: true },
    })
    const snapshots = latestFeedbackCheckIns([latest, older])
    const blocked = CHECK_IN_DEFINITIONS
      .find((definition) => definition.id === 'work-check-in')
      ?.options.find((option) => option.value === 'blocked')

    expect(snapshots.work?.value).toBe('blocked')
    expect(blocked?.description).toContain('阻塞点')
    expect(blocked?.action).toMatchObject({ id: 'unblock-next-step', target: 'generator' })
  })

  it('does not append events while the feedback layer is disabled', () => {
    const current = state()
    current.settings.enabled = false
    const next = appendFeedbackEvent(current, event('ignored', 'outcome', 'generated'), NOW)
    expect(next.events).toHaveLength(0)
  })

  it('removes paths, links, file names, and request identifiers from system notices', () => {
    const safe = privacySafeSystemNotice(
      '已导出到 /Users/demo/private/report.csv，来源 https://example.com/a，请求 ID：req_secret',
    )
    expect(safe).not.toContain('/Users')
    expect(safe).not.toContain('report.csv')
    expect(safe).not.toContain('example.com')
    expect(safe).not.toContain('req_secret')
  })

  it('recognizes legacy and structured connectivity notices', () => {
    expect(feedbackConnectivityNoticeState('网络已断开，已进入离线浏览模式')).toBe('offline')
    expect(feedbackConnectivityNoticeState('网络已恢复，正在刷新数据')).toBe('online')
    expect(feedbackConnectivityNoticeState(event('structured', 'outcome', 'warning', {
      label: '自定义网络提示',
      meta: { noticeCategory: 'connectivity', noticeState: 'offline' },
    }))).toBe('offline')
    expect(feedbackConnectivityNoticeState(event('user-label', 'reflection', 'progressing', {
      label: '网络已恢复，个人记录',
      source: 'explicit',
    }))).toBeUndefined()
    expect(feedbackConnectivityNoticeState('素材已保存')).toBeUndefined()
  })

  it('groups legacy connectivity flapping before limiting the feedback timeline', () => {
    const events = [
      event('user-before', 'reflection', 'achieved', {
        createdAt: '2026-07-30T07:59:00.000Z',
        label: '完成一次真实反馈',
        source: 'explicit',
      }),
      ...Array.from({ length: 20 }, (_, index) => event(`network-${index}`, 'outcome', 'info', {
        context: 'system',
        createdAt: new Date(NOW.getTime() + index * 1_000).toISOString(),
        label: index % 2 ? '网络已恢复，正在刷新数据' : '网络已断开，已进入离线浏览模式',
        loopId: undefined,
        source: 'system',
      })),
      event('user-after', 'reflection', 'progressing', {
        createdAt: '2026-07-30T08:01:00.000Z',
        label: '记录工作进展',
        source: 'explicit',
      }),
    ]

    const timeline = feedbackTimelineEvents(events)
    expect(timeline.map((item) => item.id)).toContain('user-before')
    expect(timeline.map((item) => item.id)).toContain('user-after')
    expect(timeline).toHaveLength(3)
    expect(timeline[1].label).toContain('网络状态变化 20 次')
    expect(timeline[1].meta).toMatchObject({ groupedNoticeCount: 20, noticeState: 'online' })
    expect(feedbackTimelineEvents(events, 0)).toEqual([])
  })

  it('builds useful insights from result value, reasons, and check-ins', () => {
    const events = [
      event('intent', 'intent', 'learn'),
      event('outcome', 'outcome', 'generated'),
      event('assessment-1', 'assessment', 'adopted'),
      event('assessment-2', 'assessment', 'irrelevant', { loopId: 'loop:2', reason: 'scope' }),
      event('assessment-3', 'assessment', 'irrelevant', { loopId: 'loop:3', reason: 'scope' }),
      event('check-in', 'reflection', 'blocked', {
        context: 'work',
        loopId: 'check-in:1',
        meta: { checkIn: true },
      }),
      event('learning-confidence', 'intent', 'high', {
        context: 'learning',
        loopId: 'learning:1',
      }),
      event('learning-result', 'reflection', 'again', {
        context: 'learning',
        loopId: 'learning:1',
      }),
    ]
    const insights = feedbackInsights(events, NOW)

    expect(insights.some((insight) => insight.id === 'generation-value')).toBe(true)
    expect(insights.find((insight) => insight.id === 'generation-reason')?.title).toContain('范围不对')
    expect(insights.find((insight) => insight.id === 'generation-reason')?.action?.target).toBe('generator')
    expect(insights.find((insight) => insight.id === 'check-in-pattern')?.title).toContain('工作')
    expect(insights.find((insight) => insight.id === 'learning-calibration')?.detail).toContain('非常确定')
    expect(insights.find((insight) => insight.id === 'learning-calibration')?.action?.target).toBe('memory')
  })
})
