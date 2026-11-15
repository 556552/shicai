type WorkspaceLeaveGuard = (proceed: () => void) => boolean
const guards = new Set<WorkspaceLeaveGuard>()

/** 导航壳只依赖轻量注册表，确认界面与草稿判断留在按需加载的编辑器。 */
export function registerWorkspaceLeaveGuard(guard: WorkspaceLeaveGuard) {
  guards.add(guard)
  return () => { guards.delete(guard) }
}

/** 返回是否已拦截；放弃修改后由对应编辑器调用 proceed，未拦截时由导航自行继续。 */
export function requestWorkspaceLeave(proceed: () => void) {
  return [...guards].reverse().some((guard) => guard(proceed))
}