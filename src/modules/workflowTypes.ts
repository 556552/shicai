import type { SceneTemplatePackageConfig } from './sceneTemplatePackages'

export type WorkflowLauncherMode = 'off' | 'manual' | 'first-run'
export type WorkflowContentMode = 'sample' | 'custom'
export type WorkflowNextAction = 'generator' | 'import' | 'memory' | 'materials'
export type WorkflowPurpose = 'decide' | 'learn' | 'organize' | 'inspire'
export type WorkflowInputFormat = 'lines' | 'blocks' | 'document' | 'images'

export type WorkflowDefinition = {
  id: string
  version: 1
  name: string
  description: string
  highlights: string[]
  purpose: WorkflowPurpose
  promise: string
  inputFormat: WorkflowInputFormat
  inputLabel: string
  inputPlaceholder: string
  customContentRequired: boolean
  nextAction: WorkflowNextAction
  config: SceneTemplatePackageConfig
}

export type WorkflowInstance = {
  id: number
  workflowKey: string
  workflowVersion: number
  name: string
  status: 'ready' | 'archived' | 'undone'
  currentStep: string
  groupId: number | null
  groupName: string | null
  contentMode: WorkflowContentMode
  installedItemIds: number[]
  setup: Record<string, unknown>
  config: Record<string, unknown>
  definition: Record<string, unknown>
  completedAt: string | null
  archivedAt: string | null
  createdAt: string
  updatedAt: string
}

export type WorkflowLauncherState = {
  mode: WorkflowLauncherMode
  onboardingVersion: number
  dismissedAt: string | null
  completedAt: string | null
  eligibleForFirstRun: boolean
  instances: WorkflowInstance[]
}

export type WorkflowInstallItem = {
  title: string
  text: string
  tags: string[]
}

export type WorkflowInstallPayload = {
  workflowKey: string
  workflowVersion: number
  name: string
  groupName: string
  requestId: string
  contentMode: WorkflowContentMode
  items: WorkflowInstallItem[]
  config: Record<string, unknown>
  definition: Record<string, unknown>
  setup: Record<string, unknown>
}

export type WorkflowInstallResult = {
  instance: WorkflowInstance
  reused: boolean
  message: string
}

export type WorkflowActivationDetail = {
  instance: WorkflowInstance
  action: WorkflowNextAction
}
