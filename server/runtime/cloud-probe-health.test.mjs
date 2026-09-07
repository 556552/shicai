import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
const root = path.resolve(import.meta.dirname, '../..')
await test('SSH probe consumes all key lines under pipefail without reporting a false failure', async () => {
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'shicai-probe-audit-'))
try {
 await fs.writeFile(path.join(dir,'curl'),'#!/usr/bin/env python3\nimport sys\na=sys.argv\nif "-o" in a:\n open(a[a.index("-o")+1],"w").write(\'{"ok":true}\')\n sys.stdout.write("200")\n',{mode:0o700})
 await fs.writeFile(path.join(dir,'ssh-keyscan'),'#!/usr/bin/env bash\nprintf "%s\\n" "example.test ssh-ed25519 AAAATESTFIRST"\nsleep 0.1\nprintf "%s\\n" "example.test ssh-rsa AAAATESTSECOND"\n',{mode:0o700})
 const result=spawnSync('bash',[path.join(root,'scripts/cloud-probe-health.sh')],{encoding:'utf8',env:{...process.env,PATH:dir+path.delimiter+process.env.PATH,HEALTH_URL:'https://example.test/api/health',SSH_HOST:'example.test',PROBE_STATE_FILE:path.join(dir,'state.json'),OPS_ALERT_WEBHOOK_URL:'',OPS_ALERT_WEBHOOK_URL_FILE:''}})
 assert.equal(result.status,0)
 assert.match(result.stdout,/probe-ok/)
}finally{await fs.rm(dir,{recursive:true,force:true})}
})