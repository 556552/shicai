import assert from 'node:assert/strict'
import test from 'node:test'
import { isDatabaseConfigLocked, resolveMysqlPoolConnectionLimit } from './config.mjs'

test('MySQL 连接预算在多实例之间平均分配并保留运维连接', () => {
  assert.equal(resolveMysqlPoolConnectionLimit({
    requestedLimit: 30,
    instanceCount: 5,
    serverMaxConnections: 151,
    reservedConnections: 20,
  }), 26)
  assert.equal(resolveMysqlPoolConnectionLimit({
    requestedLimit: 30,
    instanceCount: 2,
    serverMaxConnections: 151,
    reservedConnections: 20,
  }), 30)
})

test('非桌面环境默认锁定数据库连接配置，可用环境变量显式打开', () => {
  const previousLocked = process.env.DATABASE_CONFIG_LOCKED
  const previousDesktop = process.env.LOCAL_DESKTOP
  try {
    delete process.env.DATABASE_CONFIG_LOCKED
    delete process.env.LOCAL_DESKTOP
    assert.equal(isDatabaseConfigLocked(), true)
    process.env.LOCAL_DESKTOP = '1'
    assert.equal(isDatabaseConfigLocked(), false)
    process.env.DATABASE_CONFIG_LOCKED = '0'
    delete process.env.LOCAL_DESKTOP
    assert.equal(isDatabaseConfigLocked(), false)
    process.env.DATABASE_CONFIG_LOCKED = '1'
    process.env.LOCAL_DESKTOP = '1'
    assert.equal(isDatabaseConfigLocked(), true)
  } finally {
    if (previousLocked === undefined) delete process.env.DATABASE_CONFIG_LOCKED
    else process.env.DATABASE_CONFIG_LOCKED = previousLocked
    if (previousDesktop === undefined) delete process.env.LOCAL_DESKTOP
    else process.env.LOCAL_DESKTOP = previousDesktop
  }
})

test('未知服务端连接上限时保留显式连接池配置', () => {
  assert.equal(resolveMysqlPoolConnectionLimit({
    requestedLimit: 48,
    instanceCount: 8,
    serverMaxConnections: 0,
    reservedConnections: 20,
  }), 48)
})
