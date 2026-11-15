import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'

const state = vi.hoisted(() => ({ value: false }))
vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(),
  useState: () => [state.value, (value: boolean) => { state.value = value }],
}))
vi.mock('./useAppEnvironment', () => ({ useStableEvent: (callback: unknown) => callback }))
vi.mock('./dialogs', () => ({ ConfirmDialog: 'confirmation' }))
import { useUnsavedChangesGuard } from './useUnsavedChangesGuard'

type Options = Parameters<typeof useUnsavedChangesGuard>[0]
type Confirmation = ReactElement<{ onCancel: () => void; onConfirm: () => void; busy: boolean }>
const GuardHarness = (options: Options) => useUnsavedChangesGuard(options)
beforeEach(() => { state.value = false })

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
})