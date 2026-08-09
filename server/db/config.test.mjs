import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveMysqlPoolConnectionLimit } from './config.mjs'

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

test('未知服务端连接上限时保留显式连接池配置', () => {
  assert.equal(resolveMysqlPoolConnectionLimit({
    requestedLimit: 48,
    instanceCount: 8,
    serverMaxConnections: 0,
    reservedConnections: 20,
  }), 48)
})
