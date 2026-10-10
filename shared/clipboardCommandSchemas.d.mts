import type { ClipboardState } from '../src/modules/clipboardTypes'

export const CLIPBOARD_STATE_MAX_BYTES: number
export const CLIPBOARD_WRITE_PROTOCOL_VERSION: number
export function validateClipboardState(payload: unknown): ClipboardState
export const CLIPBOARD_COMMAND_PAYLOAD_SCHEMAS: Readonly<Record<string, (payload: unknown) => unknown>>