import assert from 'node:assert/strict'
import test from 'node:test'
import { createReadingRepository } from '../domain/reading.repository.mjs'
import { createServerCommandContext } from './core.mjs'
import { strictDependencyContext } from './dependency-context.mjs'

test('reading commands initialize with the real strict server dependency context', () => {
  // 普通对象允许缺失依赖回退，生产的严格代理会在读取缺失键时直接抛错。
  const context = strictDependencyContext(createServerCommandContext())
  assert.doesNotThrow(() => createReadingRepository(context))
})