export type CalendarErrorCode =
  | 'INVALID_DATE'
  | 'INVALID_TIME'
  | 'INVALID_TIME_RANGE'
  | 'INVALID_LOCATION'
  | 'UNKNOWN_TIME_ZONE'
  | 'NONEXISTENT_LOCAL_TIME'
  | 'DATA_PACK_INVALID'
  | 'DATA_OUT_OF_RANGE'
  | 'RULE_PROFILE_INVALID'
  | 'CANDIDATE_LIMIT_EXCEEDED'
  | 'CRYPTO_UNAVAILABLE'

export type CalendarErrorDetails = Readonly<Record<string, boolean | number | string | null>>

export class CalendarEngineError extends Error {
  readonly code: CalendarErrorCode
  readonly details: CalendarErrorDetails
  readonly recoverable: boolean

  constructor(
    code: CalendarErrorCode,
    message: string,
    details: CalendarErrorDetails = {},
    recoverable = true,
  ) {
    super(message)
    this.name = 'CalendarEngineError'
    this.code = code
    this.details = details
    this.recoverable = recoverable
  }
}

export function calendarError(
  code: CalendarErrorCode,
  message: string,
  details: CalendarErrorDetails = {},
  recoverable = true,
) {
  return new CalendarEngineError(code, message, details, recoverable)
}

export function isCalendarEngineError(error: unknown): error is CalendarEngineError {
  return error instanceof CalendarEngineError
}
