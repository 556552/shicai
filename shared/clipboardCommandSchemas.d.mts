import type { ClipboardState } from '../src/modules/clipboardTypes'

export const CLIPBOARD_STATE_MAX_BYTES: number
export const CLIPBOARD_WRITE_PROTOCOL_VERSION: number
export const CLIPBOARD_NORMALIZATION_VERSION: 2
export const CLIPBOARD_WARNING_LIMITS: Readonly<{ count: number; length: number }>
export const CLIPBOARD_IMAGE_NAME_LIMIT: number
export const CLIPBOARD_PREFERENCE_LIMITS: Readonly<Record<'maxRecords' | 'retentionDays' | 'maxBytes', Readonly<{ min: number; max: number }>>>
export const CLIPBOARD_TAG_LIMITS: Readonly<{ count: number; length: number }>
export function validateClipboardState(payload: unknown, sizeErrorMessage?: string): ClipboardState
export const CLIPBOARD_COMMAND_PAYLOAD_SCHEMAS: Readonly<Record<string, (payload: unknown) => unknown>>