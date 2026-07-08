export function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function objectOrEmpty(value) {
  return isPlainObject(value) ? value : {}
}

export function allowedValue(value, allowedValues, fallback) {
  return allowedValues.includes(value) ? value : fallback
}
