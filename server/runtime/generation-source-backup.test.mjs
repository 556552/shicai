import assert from 'node:assert/strict'
import test from 'node:test'
import { backupGenerationSourceScope, restoreGenerationSourceScope } from './generation-source-backup.mjs'

test('smart view generation sources use stable backup keys', () => {
  const backedUp = backupGenerationSourceScope(
    { kind: 'smartView', smartViewId: 12 },
    new Map(),
    new Map(),
    new Map([[12, 'smart-view-12']]),
  )
  assert.deepEqual(backedUp, { kind: 'smartView', smartViewBackupId: 'smart-view-12' })
  assert.deepEqual(
    restoreGenerationSourceScope(backedUp, new Map(), new Map(), new Map([['smart-view-12', 42]])),
    { kind: 'smartView', smartViewId: 42 },
  )
})

test('missing smart view mappings safely clear stale generation sources', () => {
  assert.equal(
    backupGenerationSourceScope({ kind: 'smartView', smartViewId: 99 }, new Map(), new Map(), new Map()),
    null,
  )
  assert.equal(
    restoreGenerationSourceScope({ kind: 'smartView', smartViewBackupId: 'missing' }, new Map(), new Map(), new Map()),
    null,
  )
})
