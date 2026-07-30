import {
  enqueueAutomationTask,
  initializeAutomationState,
  loadAutomationState,
  updateAutomationTask,
} from '../runtime/automation-scheduler.mjs'

export function createAutomationRepository(ctx) {
  void ctx
  return {
    async load_automation_state() {
      return loadAutomationState()
    },

    async save_automation_state(payload) {
      return initializeAutomationState(payload.state)
    },

    async update_automation_task(payload) {
      return updateAutomationTask(payload.kind, payload.patch)
    },

    async run_automation_task(payload) {
      return enqueueAutomationTask(payload.kind)
    },
  }
}
