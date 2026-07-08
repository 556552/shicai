export function nonEmptyName(value, field) {
  const name = `${value ?? ''}`.trim()
  if (!name) throw new Error(`${field}不能为空`)
  return name
}

export function optionalLabel(value) {
  const label = `${value ?? ''}`.trim().slice(0, 120)
  return label || null
}

export function parseLines(rawText) {
  return `${rawText ?? ''}`
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter(Boolean)
}

export function uniqueGroupName(name, usedNames) {
  const baseName = nonEmptyName(name || '素材库', '素材库名称')
  if (!usedNames.has(baseName)) {
    usedNames.add(baseName)
    return baseName
  }

  let index = 2
  let nextName = `${baseName} ${index}`
  while (usedNames.has(nextName)) {
    index += 1
    nextName = `${baseName} ${index}`
  }
  usedNames.add(nextName)
  return nextName
}
