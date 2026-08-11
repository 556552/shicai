export function workflowStartupTargetRequested(search: string) {
  return new URLSearchParams(search).get('feedback') === '1'
}

export function shouldOpenWorkflowAutoPrompt(input: {
  blockingDialogOpen: boolean
  startupTargetRequested: boolean
  startupTargetSeen: boolean
}) {
  return !input.blockingDialogOpen && (!input.startupTargetRequested || input.startupTargetSeen)
}
