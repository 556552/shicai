export function validateCommandPayload<T = Record<string, unknown>>(command: string, payload?: T): T
export function commandHasSharedSchema(command: string): boolean
