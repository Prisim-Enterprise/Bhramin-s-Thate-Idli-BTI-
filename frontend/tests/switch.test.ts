import './setup'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cloudStore, switchOwner, syncAll } from '../src/data/cloudStore'
import { api } from './stubs/api'

// Two people using one browser: neither sees or sends the other's records. lib/api is replaced by stubs/api.

type Rec = { id: string; v: number }
const store = cloudStore<Rec>('test.recs', { kind: 'recs', idOf: (r) => r.id })
const ids = () => store.get().map((r) => r.id).sort()
const settle = () => new Promise((r) => setTimeout(r, 20))

test('switching login clears the copy, keeps unsent changes for their owner, and drops late answers', async () => {
  // Central Kitchen signs in and loads everything.
  api.remote = [{ id: 'central', v: 1 }]
  switchOwner('ck', 'ck|admin|CK')
  await syncAll()
  assert.deepEqual(ids(), ['central'])

  // A change that can't be sent.
  api.fail = true
  store.set([...store.get(), { id: 'unsent', v: 1 }])
  await settle()

  // An outlet signs in on the same computer: sees nothing of it, even before its own data loads.
  switchOwner('b1', 'b1|manager|B1')
  assert.deepEqual(ids(), [])
  assert.ok(!localStorage.getItem('test.recs')!.includes('central'))
  api.fail = false
  api.sent = []
  api.remote = [{ id: 'outlet', v: 1 }]
  await syncAll()
  assert.deepEqual(ids(), ['outlet'])
  assert.deepEqual(api.sent, [], 'the Central Kitchen change is not sent by the outlet')

  // The outlet's list is still on its way when the Central Kitchen signs back in.
  let release = () => {}
  api.hold = new Promise<void>((r) => { release = r })
  const late = syncAll()
  await settle()
  switchOwner('ck', 'ck|admin|CK')
  assert.deepEqual(ids(), ['unsent'], 'its unsent change is back')
  api.hold = null
  api.remote = [{ id: 'central', v: 1 }]
  await syncAll() // must run even though the outlet's sync hasn't finished
  release()
  await late
  assert.deepEqual(ids(), ['central', 'unsent'])
  assert.deepEqual(api.sent, ['unsent'], 'sent once its owner is back')
})

test('a changed role or outlet clears the copy for the same person but keeps unsent changes', async () => {
  api.fail = true
  store.set([...store.get(), { id: 'mine', v: 1 }])
  await settle()
  switchOwner('ck', 'ck|manager|B1')
  assert.deepEqual(ids(), ['mine'])
  api.fail = false
})
