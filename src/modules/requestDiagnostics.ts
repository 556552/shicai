const REQUEST_ID_PATTERN = /（请求 ID：([A-Za-z0-9._:-]{8,80})）/

export type RequestDiagnostic = {
  message: string
  requestId: string | null
}

export function requestDiagnostic(message: string): RequestDiagnostic {
  const match = message.match(REQUEST_ID_PATTERN)
  if (!match) return { message, requestId: null }
  return {
    message: message.replace(match[0], '').trim(),
    requestId: match[1],
  }
}
