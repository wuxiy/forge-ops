import assert from 'node:assert/strict'
import test from 'node:test'
import { ulid } from '../dist/ulid.js'

const ENCODING = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
// ULID 规定的格式：26 位 Crockford base32，首字符不超过 '7'
const STANDARD_ULID = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/

function timestampOf(id) {
  let time = 0
  for (const char of id.slice(0, 10)) time = time * 32 + ENCODING.indexOf(char)
  return time
}

test('ulid is a standard 26-char ULID carrying the current millisecond', () => {
  const before = Date.now()
  const id = ulid()
  const after = Date.now()
  assert.equal(id.length, 26)
  assert.match(id, STANDARD_ULID)
  assert.ok(timestampOf(id) >= before && timestampOf(id) <= after, 'time prefix is the current millisecond')
})

test('ulid values are unique and their time prefix never goes backwards', () => {
  const ids = Array.from({ length: 1000 }, () => ulid())
  assert.equal(new Set(ids).size, ids.length)
  for (let i = 1; i < ids.length; i += 1) {
    assert.ok(timestampOf(ids[i]) >= timestampOf(ids[i - 1]))
  }
})
