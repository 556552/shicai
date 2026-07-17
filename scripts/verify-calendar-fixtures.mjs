import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const FIXTURE_DIR = resolve('fixtures/calendar')
const manifest = JSON.parse(readFileSync(resolve(FIXTURE_DIR, 'manifest.json'), 'utf8'))
const ids = new Set()
let totalVectors = 0

if (manifest.schemaVersion !== 'calendar-golden-manifest-v1') {
  throw new Error('Calendar fixture manifest schema is invalid')
}

for (const file of manifest.files) {
  const content = readFileSync(resolve(FIXTURE_DIR, file.name), 'utf8')
  const checksum = createHash('sha256').update(content).digest('hex')
  if (checksum !== file.sha256) throw new Error(`${file.name} checksum mismatch`)
  const fixture = JSON.parse(content)
  if (fixture.schemaVersion !== 'calendar-golden-v1') throw new Error(`${file.name} schema is invalid`)
  if (fixture.vectorCount !== fixture.vectors.length || fixture.vectorCount !== file.vectors) {
    throw new Error(`${file.name} vector count mismatch`)
  }
  for (const vector of fixture.vectors) {
    if (!vector.id || ids.has(vector.id)) throw new Error(`${file.name} contains a missing or duplicate vector id`)
    ids.add(vector.id)
  }
  totalVectors += fixture.vectorCount
}

if (totalVectors !== manifest.totalVectors || totalVectors < 100) {
  throw new Error(`Calendar fixture total is invalid: ${totalVectors}`)
}

console.log(`Calendar fixtures verified: ${totalVectors} vectors, ${manifest.files.length} files`)
