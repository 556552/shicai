export function errorMessage(error) {
  return error instanceof Error ? error.message : '操作失败'
}

export function httpError(message, statusCode = 400) {
  const error = new Error(message)
  error.statusCode = statusCode
  return error
}
