import type { WorkflowActivationDetail } from './workflowTypes'

export const OPEN_WORKFLOW_LAUNCHER_EVENT = 'random-token-studio:open-workflow-launcher'
export const ACTIVATE_WORKFLOW_EVENT = 'random-token-studio:activate-workflow'

export function openWorkflowLauncher(sceneId = '') {
  window.dispatchEvent(new CustomEvent(OPEN_WORKFLOW_LAUNCHER_EVENT, { detail: { sceneId } }))
}

export function activateWorkflow(detail: WorkflowActivationDetail) {
  window.dispatchEvent(new CustomEvent(ACTIVATE_WORKFLOW_EVENT, { detail }))
}
