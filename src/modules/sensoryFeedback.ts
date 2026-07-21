export type SensoryFeedbackKind = 'level-change' | 'selection' | 'success' | 'warning'

const FALLBACK_PATTERNS: Record<SensoryFeedbackKind, number | number[]> = {
  'level-change': 10,
  selection: 6,
  success: [8, 28, 8],
  warning: 14,
}

export function performSensoryFeedback(kind: SensoryFeedbackKind) {
  if (typeof window === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
  if ('__TAURI_INTERNALS__' in window) {
    void import('@tauri-apps/api/event')
      .then(({ emit }) => emit('shicai://haptic', kind))
      .catch(() => undefined)
    return
  }
  navigator.vibrate?.(FALLBACK_PATTERNS[kind])
}
