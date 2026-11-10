import assert from 'node:assert/strict'
import test from 'node:test'
import { createReadingRepository } from '../domain/reading.repository.mjs'
import { createReliableRandomCommands } from '../domain/reliable-random.mjs'
import { RELIABLE_RANDOM_LIMITS } from '../domain/reliablerandom.repository.mjs'
import { createServerCommandContext } from './core.mjs'
import { strictDependencyContext } from './dependency-context.mjs'

test('reading commands initialize with the real strict server dependency context', () => {
  // 普通对象允许缺失依赖回退，生产的严格代理会在读取缺失键时直接抛错。
  const context = strictDependencyContext(createServerCommandContext())
  assert.doesNotThrow(() => createReadingRepository(context))
})

test('reliable random commands initialize with configured limits in the real strict server context', () => {
  const context = strictDependencyContext(createServerCommandContext())
  // 走服务启动时的命令工厂，普通仓库 mock 无法捕获可选依赖未注册。
  const commands = createReliableRandomCommands(context)
  assert.equal(typeof commands.create_reliable_random_session, 'function')
  assert.equal(typeof commands.draw_reliable_random, 'function')
  assert.equal(context.reliableRandomLimits, RELIABLE_RANDOM_LIMITS)
  assert.throws(() => context.unregisteredStartupDependency, /依赖未注册/)
})