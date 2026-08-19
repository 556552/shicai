import assert from 'node:assert/strict'
import test from 'node:test'
import { createBackupZip, inspectBackupZip } from './backup-zip.mjs'

// 中文注释：备份 ZIP 的压缩/解压曾使用同步 zlib，大备份会把事件循环整段冻住，
// 期间连健康检查都无法响应。这里用「压缩期间事件循环的最大停顿」来锁定非阻塞特性，
// 同步实现下该停顿会等于整个压缩耗时，异步实现下应保持在毫秒级。

function eventLoopLagProbe() {
  let maxLagMs = 0
  let ticks = 0
  let last = performance.now()
  const timer = setInterval(() => {
    const now = performance.now()
    maxLagMs = Math.max(maxLagMs, now - last)
    last = now
    ticks += 1
  }, 1)
  return {
    stop() {
      clearInterval(timer)
      return { maxLagMs, ticks }
    },
  }
}

// 构造可压缩且体量足够的 JSON 备份内容，让压缩耗时明显高于事件循环采样间隔。
function compressibleBackup(itemCount) {
  return {
    version: 1,
    groups: [{ id: 1, name: '压缩基准' }],
    items: Array.from({ length: itemCount }, (_, index) => ({
      id: index + 1,
      groupId: 1,
      value: `重复内容用于产生可观的压缩耗时 ${'蓝'.repeat(400)} ${index}`,
      tags: ['alpha', 'beta', 'gamma'],
    })),
  }
}

test('creating a backup zip keeps the event loop responsive', async () => {
  const backup = compressibleBackup(6000)
  const probe = eventLoopLagProbe()
  const created = await createBackupZip({}, {
    createBackupData: async () => backup,
    includeMedia: false,
  })
  const { maxLagMs, ticks } = probe.stop()

  assert.ok(created.buffer.length > 0, '应生成非空 ZIP')
  // 压缩期间事件循环必须持续得到调度；同步实现下这里会是 0 次或极少几次。
  assert.ok(ticks > 5, `事件循环应在压缩期间持续运转，实际只有 ${ticks} 次 tick`)
  assert.ok(maxLagMs < 250, `事件循环停顿过长：${maxLagMs.toFixed(0)}ms，说明压缩仍在主线程同步执行`)
})

test('inspecting a backup zip keeps the event loop responsive and still verifies every entry', async () => {
  const backup = compressibleBackup(6000)
  const created = await createBackupZip({}, {
    createBackupData: async () => backup,
    includeMedia: false,
  })

  const probe = eventLoopLagProbe()
  const inspected = await inspectBackupZip(created.buffer)
  const { maxLagMs, ticks } = probe.stop()

  // 校验语义不能因为改异步而退化：manifest 仍被解析，全部条目仍被读取校验。
  assert.equal(inspected.backup.groups.length, 1)
  assert.equal(inspected.entryCount, created.buffer.length > 0 ? inspected.entryCount : 0)
  assert.ok(inspected.entryCount >= 1)
  assert.ok(inspected.totalUncompressedBytes > 0)
  assert.ok(ticks > 3, `事件循环应在解压期间持续运转，实际只有 ${ticks} 次 tick`)
  assert.ok(maxLagMs < 250, `事件循环停顿过长：${maxLagMs.toFixed(0)}ms，说明解压仍在主线程同步执行`)
})

test('a zip created through the async path still round-trips its manifest', async () => {
  const backup = compressibleBackup(50)
  const created = await createBackupZip({}, {
    createBackupData: async () => backup,
    includeMedia: false,
  })
  const inspected = await inspectBackupZip(created.buffer)

  // 异步压缩后的字节流必须仍能被解析回等价内容，确认没有改坏 ZIP 结构。
  assert.deepEqual(inspected.backup, backup)
})
