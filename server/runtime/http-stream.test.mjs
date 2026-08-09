import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { Readable, Writable } from 'node:stream'
import { readRawBodyPartsToFiles, sendFile } from './http.mjs'

test('sendFile stops reading when the client closes the response', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'random-token-http-stream-'))
  const filePath = path.join(directory, 'large.bin')
  const fileSize = 8 * 1024 * 1024
  await writeFile(filePath, Buffer.alloc(fileSize, 1))
  let received = 0
  const response = new Writable({
    write(chunk, _encoding, callback) {
      received += chunk.length
      callback()
      this.destroy()
    },
  })
  response.writeHead = () => response
  try {
    await sendFile(response, 200, filePath)
    assert.ok(received > 0)
    assert.ok(received < fileSize)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('binary request parts preserve boundaries across incoming chunks', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'random-token-http-parts-'))
  const primaryPath = path.join(directory, 'primary.bin')
  const thumbnailPath = path.join(directory, 'thumbnail.bin')
  const request = Readable.from([Buffer.from('abc'), Buffer.from('defghi')])
  request.headers = { 'content-length': '9' }
  try {
    const size = await readRawBodyPartsToFiles(request, [
      { filePath: primaryPath, size: 5 },
      { filePath: thumbnailPath, size: 4 },
    ], 9)
    assert.equal(size, 9)
    assert.equal((await readFile(primaryPath)).toString(), 'abcde')
    assert.equal((await readFile(thumbnailPath)).toString(), 'fghi')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
