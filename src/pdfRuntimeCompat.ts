export function ensurePdfRuntimeCompatibility() {
  defineRuntimeMethod(Map.prototype, 'getOrInsertComputed', mapGetOrInsertComputed)
  defineRuntimeMethod(Map.prototype, 'getOrInsert', mapGetOrInsert)
  defineRuntimeMethod(WeakMap.prototype, 'getOrInsertComputed', weakMapGetOrInsertComputed)
  defineRuntimeMethod(WeakMap.prototype, 'getOrInsert', weakMapGetOrInsert)
}

function defineRuntimeMethod(host: object, name: string, method: unknown) {
  const methods = host as Record<string, unknown>
  if (typeof methods[name] === 'function') return
  Object.defineProperty(host, name, {
    configurable: true,
    value: method,
    writable: true,
  })
}

function mapGetOrInsertComputed<Key, Value>(this: Map<Key, Value>, key: Key, callback: (key: Key) => Value) {
  if (!this.has(key)) this.set(key, callback(key))
  return this.get(key)
}

function mapGetOrInsert<Key, Value>(this: Map<Key, Value>, key: Key, value: Value) {
  if (!this.has(key)) this.set(key, value)
  return this.get(key)
}

function weakMapGetOrInsertComputed<Key extends object, Value>(this: WeakMap<Key, Value>, key: Key, callback: (key: Key) => Value) {
  if (!this.has(key)) this.set(key, callback(key))
  return this.get(key)
}

function weakMapGetOrInsert<Key extends object, Value>(this: WeakMap<Key, Value>, key: Key, value: Value) {
  if (!this.has(key)) this.set(key, value)
  return this.get(key)
}

ensurePdfRuntimeCompatibility()
