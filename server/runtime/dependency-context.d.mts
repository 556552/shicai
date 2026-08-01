export function strictDependencyContext<Context extends object>(
  context: Context,
  label?: string,
): Context & Record<string, unknown>
