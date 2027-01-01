import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveObjectURL } from 'node:buffer'
import { createHash } from 'node:crypto'
import { portrait } from '../web/portraits.js'

test('all static expressions render unique offline images and reuse the same resource', async () => {
  const models = new Set()
  for (const [prefix, start, end] of [['p',0,15], ['c',1,50]]) {
    for (let i=start; i<=end; i++) {
      const id = prefix + i
      for (const mood of ['calm','smile','wow','cool','frown']) {
        const tag = portrait(id, mood)
        assert.equal(portrait(id,mood), tag)
        const bitmap = resolveObjectURL(tag.match(/src="(blob:[^"]+)"/)[1])
        const bytes = Buffer.from(await bitmap.arrayBuffer())
        assert.equal(bitmap.type, 'image/bmp')
        assert.equal(bytes.toString('ascii',0,2), 'BM')
        assert.equal(bytes.readUInt32LE(2), bytes.length)
        assert.equal(bytes.readInt32LE(18), -bytes.readInt32LE(22))
        assert.equal(bytes.length, 54 + 3 * bytes.readInt32LE(18) ** 2)
        models.add(createHash('sha256').update(bytes).digest('hex'))
      }
    }
  }
  assert.equal(models.size, 330)
  assert.equal(portrait('p0','unknown'),portrait('p0'))
})
