import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'

const state = vi.hoisted(() => ({ value: false, pendingLeave: { current: null as (() => void) | null }, cleanup: undefined as (() => void) | undefined }))
vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(),
  useState: () => [state.value, (value: boolean) => { state.value = value }],
  useRef: () => state.pendingLeave,
  useEffect: (effect: () => (() => void) | undefined) => { state.cleanup?.(); state.cleanup = effect() },
}))
vi.mock('./useAppEnvironment', () => ({ useStableEvent: (callback: unknown) => callback }))
vi.mock('./dialogs', () => ({ ConfirmDialog: 'confirmation' }))
import { useUnsavedChangesGuard } from './useUnsavedChangesGuard'
import { requestWorkspaceLeave } from './workspaceLeaveGuard'

type Options = Parameters<typeof useUnsavedChangesGuard>[0]
type Confirmation = ReactElement<{ onCancel: () => void; onConfirm: () => void; busy: boolean }>
const GuardHarness = (options: Options) => useUnsavedChangesGuard(options)
beforeEach(() => { state.value = false; state.pendingLeave.current = null })
afterEach(() => { state.cleanup?.(); state.cleanup = undefined })

describe('未保存内容关闭决策', () => {
  it('空白或恢复原值的草稿直接关闭，不显示确认', () => {
    const onClose = vi.fn()
    const guard = GuardHarness({ isDirty: () => false, onClose })
    guard.requestClose()
    expect(onClose).toHaveBeenCalledOnce()
    expect(state.value).toBe(false)
  })

  it('第一次关闭保留修改，继续编辑后仍可重新决定放弃', () => {
    const onClose = vi.fn()
    const options = { isDirty: () => true, onClose }
    GuardHarness(options).requestClose()
    expect(onClose).not.toHaveBeenCalled()
    ;(GuardHarness(options).confirmation as Confirmation).props.onCancel()
    expect(state.value).toBe(false)
    expect(onClose).not.toHaveBeenCalled()
    GuardHarness(options).requestClose()
    ;(GuardHarness(options).confirmation as Confirmation).props.onConfirm()
    expect(onClose).toHaveBeenCalledOnce()
    expect(state.value).toBe(false)
  })

  it('保存或载入期间不关闭，确认后遇到保存锁也不能丢弃', () => {
    const onClose = vi.fn()
    const isDirty = vi.fn(() => true)
    GuardHarness({ blocked: true, isDirty, onClose }).requestClose()
    expect(isDirty).not.toHaveBeenCalled()
    GuardHarness({ isDirty, onClose }).requestClose()
    const confirmation = GuardHarness({ blocked: true, isDirty, onClose }).confirmation as Confirmation
    expect(confirmation.props.busy).toBe(true)
    confirmation.props.onConfirm()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('跨工作区离开复用确认，继续编辑取消待导航，明确放弃才执行导航', () => {
    const onClose = vi.fn()
    const proceed = vi.fn()
    const options = { guardWorkspaceLeave: true, isDirty: () => true, onClose }
    GuardHarness(options)
    expect(requestWorkspaceLeave(proceed)).toBe(true)
    expect(proceed).not.toHaveBeenCalled()
    ;(GuardHarness(options).confirmation as Confirmation).props.onCancel()
    GuardHarness(options)
    expect(proceed).not.toHaveBeenCalled()
    expect(requestWorkspaceLeave(proceed)).toBe(true)
    ;(GuardHarness(options).confirmation as Confirmation).props.onConfirm()
    expect(proceed).toHaveBeenCalledOnce()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('导航保存锁优先于dirty判断，空白草稿和卸载后的编辑器不会拦截', () => {
    const proceed = vi.fn()
    const isDirty = vi.fn(() => false)
    const options = { guardWorkspaceLeave: true, blocked: true, isDirty, onClose: vi.fn() }
    GuardHarness(options)
    expect(requestWorkspaceLeave(proceed)).toBe(true)
    expect(isDirty).not.toHaveBeenCalled()
    GuardHarness({ ...options, blocked: false })
    expect(requestWorkspaceLeave(proceed)).toBe(false)
    GuardHarness({ ...options, isDirty: () => true })
    state.cleanup?.()
    expect(requestWorkspaceLeave(proceed)).toBe(false)
    expect(proceed).not.toHaveBeenCalled()
  })
})