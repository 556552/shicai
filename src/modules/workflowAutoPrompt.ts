export function workflowStartupTargetRequested(search: string) {
  const params = new URLSearchParams(search)
  // 中文注释：显式直达工作区时优先展示用户请求的内容，不用首次引导覆盖。
  return params.get('feedback') === '1' || Boolean(params.get('workspace')?.trim())
}

export function shouldOpenWorkflowAutoPrompt(input: {
  blockingDialogOpen: boolean
  startupTargetRequested: boolean
  startupTargetSeen: boolean
}) {
  return !input.blockingDialogOpen && (!input.startupTargetRequested || input.startupTargetSeen)
}
