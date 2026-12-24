// Hotel isolation tests: npm test (in software/backend).
// Runs the real code of both Workers (PRISIM app API and Control Panel API) in Node against local, in-memory
// databases and buckets (tests/wrangler.test.toml), with a stand-in for Supabase's login service.
// Two working hotels (bti on DB/FILES, demo on DB_DEMO/FILES_DEMO), plus a suspended one, one still being set up,
// and logins pointing at hotels that do not exist. Nothing touches Cloudflare or Supabase.

import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, mkdtempSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { getPlatformProxy, unstable_splitSqlQuery } from 'wrangler'

const here = dirname(fileURLToPath(import.meta.url))
const backend = join(here, '..')
const out = mkdtempSync(join(tmpdir(), 'prisim-hotels-'))

// Bundle both Workers as they are deployed.
const bundle = async (entry, name) => {
  await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', outfile: join(out, name), logLevel: 'error' })
  return import(pathToFileURL(join(out, name)).href)
}
const app = (await bundle(join(backend, 'src/index.ts'), 'app.mjs')).default
const control = (await bundle(join(backend, '../../control-panel/backend/src/index.ts'), 'control.mjs')).default

const { env, dispose } = await getPlatformProxy({ configPath: join(backend, 'tests/wrangler.test.toml'), persist: false })
after(() => dispose())

const runSql = async (db, sql) => { for (const q of unstable_splitSqlQuery(sql)) if (q.trim()) await db.prepare(q).run() }
for (const f of readdirSync(join(backend, 'migrations')).sort()) {
  const sql = readFileSync(join(backend, 'migrations', f), 'utf8')
  await runSql(env.DB, sql)
  await runSql(env.DB_DEMO, sql)
}
for (const f of readdirSync(join(backend, 'platform-migrations')).sort()) await runSql(env.PLATFORM, readFileSync(join(backend, 'platform-migrations', f), 'utf8'))
const now = new Date().toISOString()
const addHotel = (id, name, status, db, files) => env.PLATFORM.prepare('INSERT INTO hotels (id, name, status, db_binding, files_binding, data, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
  .bind(id, name, status, db, files, '{}', now, now, 'test').run()
await addHotel('demo', 'Demo Hotel', 'active', 'DB_DEMO', 'FILES_DEMO')
await addHotel('paused', 'Paused Hotel', 'suspended', 'DB_DEMO', 'FILES_DEMO')
await addHotel('newbie', 'New Hotel', 'setup', 'DB_NEWBIE', 'FILES_NEWBIE') // registered, database not bound yet

// ---- Stand-in for Supabase: logins by token, and the admin API the Control Panel uses ----
const users = new Map()
const tokens = new Map()
let seq = 0
const addUser = (token, email, meta) => {
  const id = `00000000-0000-4000-9000-${String(++seq).padStart(12, '0')}`
  users.set(id, { id, email, app_metadata: meta, user_metadata: { name: email.split('@')[0] }, created_at: now, last_sign_in_at: null, banned_until: null })
  if (token) tokens.set(token, id)
  return id
}
addUser('bti-admin', 'owner@bti.test', { role: 'admin', branch: 'HO' }) // made before hotels existed: no hotel, so BTI
const btiCashierId = addUser('bti-cashier', 'cashier@bti.test', { role: 'cashier', branch: 'B1', hotel: 'bti' })
addUser('demo-admin', 'owner@demo.test', { role: 'admin', branch: 'HO', hotel: 'demo' })
addUser('paused-admin', 'owner@paused.test', { role: 'admin', branch: 'HO', hotel: 'paused' })
addUser('newbie-admin', 'owner@newbie.test', { role: 'admin', branch: 'HO', hotel: 'newbie' })
addUser('ghost-admin', 'owner@ghost.test', { role: 'admin', branch: 'HO', hotel: 'ghost' })
addUser('odd-admin', 'owner@odd.test', { role: 'admin', branch: 'HO', hotel: 'DB' }) // a binding name, not a hotel id

const realFetch = globalThis.fetch
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url)
  if (url.origin !== 'https://supabase.test') return realFetch(input, init)
  const method = (init.method ?? 'GET').toUpperCase()
  const auth = new Headers(init.headers).get('Authorization')?.replace(/^Bearer /, '')
  if (url.pathname === '/auth/v1/user') return tokens.has(auth) ? reply(users.get(tokens.get(auth))) : reply({ msg: 'bad token' }, 401)
  assert.equal(auth, 'test-secret', 'admin calls must use the secret key')
  const m = url.pathname.match(/^\/auth\/v1\/admin\/users(?:\/([^/]+))?$/)
  if (m && !m[1] && method === 'GET') return reply({ users: [...users.values()] })
  if (m && !m[1] && method === 'POST') {
    const b = JSON.parse(init.body)
    const id = addUser(null, b.email, b.app_metadata)
    return reply(users.get(id))
  }
  if (m && m[1] && method === 'GET') return users.has(m[1]) ? reply(users.get(m[1])) : reply({ msg: 'not found' }, 404)
  if (m && m[1] && method === 'PUT') {
    const u = users.get(m[1]); const b = JSON.parse(init.body)
    if (b.app_metadata) u.app_metadata = b.app_metadata
    if (b.user_metadata) u.user_metadata = b.user_metadata
    return reply(u)
  }
  return reply({ msg: 'unexpected call ' + method + ' ' + url.pathname }, 500)
}

// ---- Calling the Workers the way the browser does ----
async function call(worker, token, method, path, body) {
  const headers = { Authorization: `Bearer ${token}` }
  let payload
  if (body instanceof Uint8Array) { payload = body; headers['Content-Type'] = 'application/pdf'; headers['X-File-Name'] = 'bill.pdf'; headers['Content-Length'] = String(body.length) }
  else if (body !== undefined) { payload = JSON.stringify(body); headers['Content-Type'] = 'application/json' }
  const res = await worker.fetch(new Request('https://api.test' + path, { method, headers, body: payload }), env)
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch { /* a file */ }
  return { status: res.status, json, text }
}
const api = (token, method, path, body) => call(app, token, method, path, body)
const cp = (token, method, path, body) => call(control, token, method, path, body)

// ---- Tests ----

test('a login made before hotels existed belongs to BTI, and /api/me says which hotel', async () => {
  const me = await api('bti-admin', 'GET', '/api/me')
  assert.equal(me.status, 200)
  assert.equal(me.json.hotel, 'bti')
  assert.equal(me.json.hotelName, "Brahmins' Thatte Idli")
  const demo = await api('demo-admin', 'GET', '/api/me')
  assert.equal(demo.json.hotel, 'demo')
  assert.equal(demo.json.hotelName, 'Demo Hotel')
})

test('records stay in their own hotel, even with the same record id', async () => {
  assert.equal((await api('bti-admin', 'PUT', '/api/docs/bills/BL-1', { vendor: 'BTI vendor', branch: 'B1', date: '2026-12-20' })).status, 200)
  assert.equal((await api('demo-admin', 'PUT', '/api/docs/bills/BL-1', { vendor: 'Demo vendor', branch: 'B1', date: '2026-12-21' })).status, 200)
  assert.equal((await api('demo-admin', 'PUT', '/api/docs/bills/BL-2', { vendor: 'Only at demo', date: '2026-12-21' })).status, 200)
  const bti = await api('bti-admin', 'GET', '/api/docs/bills')
  const demo = await api('demo-admin', 'GET', '/api/docs/bills')
  assert.deepEqual(bti.json.map((b) => b.vendor), ['BTI vendor'])
  assert.deepEqual(demo.json.map((b) => b.vendor).sort(), ['Demo vendor', 'Only at demo'])
  // Each hotel's rows are in its own database.
  assert.equal((await env.DB.prepare("SELECT COUNT(*) n FROM docs WHERE kind = 'bills'").first()).n, 1)
  assert.equal((await env.DB_DEMO.prepare("SELECT COUNT(*) n FROM docs WHERE kind = 'bills'").first()).n, 2)
})

test('deleting in one hotel never touches another hotel', async () => {
  assert.equal((await api('demo-admin', 'DELETE', '/api/docs/bills/BL-1')).status, 200)
  assert.deepEqual((await api('bti-admin', 'GET', '/api/docs/bills')).json.map((b) => b.vendor), ['BTI vendor'])
})

test("a hotel's bill files can't be opened from another hotel", async () => {
  const up = await api('bti-admin', 'POST', '/api/files', new TextEncoder().encode('%PDF-1.4 BTI bill'))
  assert.equal(up.status, 200, up.text)
  assert.equal((await api('bti-admin', 'GET', '/api/files/' + encodeURIComponent(up.json.key))).text, '%PDF-1.4 BTI bill')
  const other = await api('demo-admin', 'GET', '/api/files/' + encodeURIComponent(up.json.key))
  assert.equal(other.status, 404)
  assert.equal(await env.FILES_DEMO.get(up.json.key), null)
})

test("settings and the dashboards switch are each hotel's own", async () => {
  // Turned off in the Control Panel for BTI only.
  assert.equal((await cp('bti-admin', 'POST', '/api/system', { off: true, message: 'BTI closed' })).status, 200)
  assert.equal((await api('bti-admin', 'GET', '/api/system')).json.off, true)
  assert.equal((await api('demo-admin', 'GET', '/api/system')).json.off, false)
  assert.equal((await api('bti-cashier', 'GET', '/api/docs/bills')).status, 503) // BTI staff are stopped...
  assert.equal((await api('demo-admin', 'GET', '/api/docs/bills')).status, 200) // ...demo carries on
  assert.equal((await cp('bti-admin', 'POST', '/api/system', { off: false })).json.off, false)
})

test('the settings cache keeps hotels apart (same setting name, read in a row)', async () => {
  // Both hotels' Centre Kitchen settings read (and so cached) one after the other, then one changed.
  assert.deepEqual((await api('bti-admin', 'GET', '/api/settings/ck')).json.items, {})
  assert.deepEqual((await api('demo-admin', 'GET', '/api/settings/ck')).json.items, {})
  await api('demo-admin', 'PUT', '/api/settings/ck', { rice: { reorder: 50, unit: 'kg' } })
  assert.deepEqual((await api('demo-admin', 'GET', '/api/settings/ck')).json.items, { rice: { reorder: 50, unit: 'kg' } })
  assert.deepEqual((await api('bti-admin', 'GET', '/api/settings/ck')).json.items, {})
  await api('bti-admin', 'PUT', '/api/settings/ck', { dal: { reorder: 20, unit: 'kg' } })
  assert.deepEqual((await api('demo-admin', 'GET', '/api/settings/ck')).json.items, { rice: { reorder: 50, unit: 'kg' } })
  assert.deepEqual((await api('bti-admin', 'GET', '/api/settings/ck')).json.items, { dal: { reorder: 20, unit: 'kg' } })
})

test('a file over 20 MB is refused even when the browser states a smaller size', async () => {
  const big = new Uint8Array(20 * 1024 * 1024 + 1)
  const res = await app.fetch(new Request('https://api.test/api/files', { method: 'POST', headers: { Authorization: 'Bearer bti-admin', 'Content-Type': 'application/pdf', 'X-File-Name': 'big.pdf' }, body: big }), env)
  assert.equal(res.status, 413)
})

test('a suspended hotel, a hotel still being set up, and an unknown hotel are all refused', async () => {
  const paused = await api('paused-admin', 'GET', '/api/docs/bills')
  assert.equal(paused.status, 403)
  assert.equal(paused.json.suspended, true)
  assert.match(paused.json.error, /Paused Hotel's PRISIM account is paused/)
  const newbie = await api('newbie-admin', 'GET', '/api/me')
  assert.equal(newbie.status, 503)
  assert.equal(newbie.json.setup, true)
  assert.equal((await api('ghost-admin', 'GET', '/api/me')).status, 403)
  assert.equal((await api('odd-admin', 'GET', '/api/me')).status, 403)
  // The Control Panel refuses them the same way.
  assert.equal((await cp('paused-admin', 'GET', '/api/permissions')).status, 403)
  assert.equal((await cp('ghost-admin', 'GET', '/api/permissions')).status, 403)
})

test("the Control Panel lists and changes only its own hotel's logins", async () => {
  const bti = await cp('bti-admin', 'GET', '/api/users')
  assert.deepEqual(bti.json.map((l) => l.email), ['cashier@bti.test', 'owner@bti.test'])
  const demo = await cp('demo-admin', 'GET', '/api/users')
  assert.deepEqual(demo.json.map((l) => l.email), ['owner@demo.test'])
  // The app's own login list (e.g. "paid to") is limited the same way.
  assert.deepEqual((await api('demo-admin', 'GET', '/api/users')).json.map((l) => l.email), ['owner@demo.test'])
  // Demo's admin can't change BTI's cashier, and isn't even told the login exists.
  const steal = await cp('demo-admin', 'PATCH', '/api/users/' + btiCashierId, { role: 'admin', branch: 'HO' })
  assert.equal(steal.status, 404)
  assert.equal(users.get(btiCashierId).app_metadata.role, 'cashier')
  // BTI's admin can, and the login stays in BTI.
  assert.equal((await cp('bti-admin', 'PATCH', '/api/users/' + btiCashierId, { role: 'manager' })).status, 200)
  assert.equal(users.get(btiCashierId).app_metadata.role, 'manager')
  assert.equal(users.get(btiCashierId).app_metadata.hotel, 'bti')
})

test("a login created in the Control Panel belongs to the creating admin's hotel", async () => {
  const made = await cp('demo-admin', 'POST', '/api/users', { email: 'cashier@demo.test', password: 'long-enough', role: 'cashier', branch: 'B1' })
  assert.equal(made.status, 200, made.text)
  const u = [...users.values()].find((x) => x.email === 'cashier@demo.test')
  assert.equal(u.app_metadata.hotel, 'demo')
  assert.deepEqual((await cp('demo-admin', 'GET', '/api/users')).json.map((l) => l.email), ['cashier@demo.test', 'owner@demo.test'])
  assert.ok(!(await cp('bti-admin', 'GET', '/api/users')).json.some((l) => l.email === 'cashier@demo.test'))
})

test("each hotel's activity log holds only its own activity", async () => {
  const bti = await cp('bti-admin', 'GET', '/api/activity?days=1')
  const demo = await cp('demo-admin', 'GET', '/api/activity?days=1')
  assert.ok(bti.json.events.length > 0 && demo.json.events.length > 0)
  assert.ok(bti.json.events.every((e) => !e.email.endsWith('@demo.test')), 'BTI sees no demo activity')
  assert.ok(demo.json.events.every((e) => !e.email.endsWith('@bti.test')), 'demo sees no BTI activity')
})

test('the nightly backup copies every working hotel into its own folder, plus the hotel list', async () => {
  await app.scheduled({}, env)
  const day = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)
  const keys = (await env.BACKUPS.list({ limit: 1000 })).objects.map((o) => o.key)
  assert.ok(keys.includes(`platform/${day}.sql`))
  assert.ok(keys.includes(`hotels/bti/db/${day}.sql`))
  assert.ok(keys.includes(`hotels/demo/db/${day}.sql`))
  assert.ok(keys.includes(`hotels/paused/db/${day}.sql`), 'a suspended hotel is still backed up')
  assert.ok(!keys.some((k) => k.startsWith('hotels/newbie/')), 'a hotel still being set up has nothing to back up')
  assert.ok(keys.some((k) => k.startsWith('hotels/bti/files/bills/')), "BTI's bill file is copied into BTI's folder")
  assert.ok(!keys.some((k) => k.startsWith('hotels/demo/files/')), 'demo has no files')
  const btiDump = await (await env.BACKUPS.get(`hotels/bti/db/${day}.sql`)).text()
  const demoDump = await (await env.BACKUPS.get(`hotels/demo/db/${day}.sql`)).text()
  assert.match(btiDump, /BTI vendor/)
  assert.doesNotMatch(btiDump, /Only at demo/)
  assert.match(demoDump, /Only at demo/)
  assert.doesNotMatch(demoDump, /BTI vendor/)
  // Each hotel's activity log says it was backed up.
  assert.equal((await env.DB.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'backup'").first()).n, 1)
  assert.equal((await env.DB_DEMO.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'backup'").first()).n, 2) // demo and paused share it here
})
