import { describe, expect, it } from 'vitest'
import { shouldOpenWorkflowAutoPrompt, workflowStartupTargetRequested } from './workflowAutoPrompt'

describe('workflow launcher auto prompt coordination', () => {
  it('recognizes the feedback center startup target without treating unrelated queries as dialogs', () => {
    expect(workflowStartupTargetRequested('?feedback=1')).toBe(true)
    expect(workflowStartupTargetRequested('?feedback=review')).toBe(false)
    expect(workflowStartupTargetRequested('?workspace=learning')).toBe(true)
    expect(workflowStartupTargetRequested('?workspace=exam')).toBe(true)
    expect(workflowStartupTargetRequested('?workspace=')).toBe(false)
    expect(workflowStartupTargetRequested('?theme=dark')).toBe(false)
  })

  it('waits for a requested startup target to appear and close', () => {
    expect(shouldOpenWorkflowAutoPrompt({ blockingDialogOpen: false, startupTargetRequested: true, startupTargetSeen: false })).toBe(false)
    expect(shouldOpenWorkflowAutoPrompt({ blockingDialogOpen: true, startupTargetRequested: true, startupTargetSeen: true })).toBe(false)
    expect(shouldOpenWorkflowAutoPrompt({ blockingDialogOpen: false, startupTargetRequested: true, startupTargetSeen: true })).toBe(true)
  })

  it('opens normally when no startup target or competing dialog exists', () => {
    expect(shouldOpenWorkflowAutoPrompt({ blockingDialogOpen: false, startupTargetRequested: false, startupTargetSeen: false })).toBe(true)
    expect(shouldOpenWorkflowAutoPrompt({ blockingDialogOpen: true, startupTargetRequested: false, startupTargetSeen: false })).toBe(false)
  })
})
