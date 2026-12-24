// Hotel isolation tests: npm test (in software/backend).
// Runs the real code of both Workers (PRISIM app API and Control Panel API) in Node against local, in-memory
// databases and buckets (tests/wrangler.test.toml), with a stand-in for Supabase's login service.
// Two working hotels (bti on DB/FILES, demo on DB_DEMO/FILES_DEMO), plus a suspended one, one still being set up,
// and logins pointing at hotels that do not exist. Nothing touches Cloudflare or Supabase.

import { test, after, mock } from 'node:test'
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
addUser('staff', 'staff@prisim.test', {}) // PRISIM team (PRISIM_STAFF); its own login says nothing about role or hotel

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
    if ([...users.values()].some((u) => u.email === b.email)) return reply({ msg: 'A user with this email address has already been registered' }, 422)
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
async function call(worker, token, method, path, body, hotel, useEnv = env) {
  const headers = { Authorization: `Bearer ${token}` }
  if (hotel) headers['X-Hotel'] = hotel
  let payload
  if (body instanceof Uint8Array) { payload = body; headers['Content-Type'] = 'application/pdf'; headers['X-File-Name'] = 'bill.pdf'; headers['Content-Length'] = String(body.length) }
  else if (body !== undefined) { payload = JSON.stringify(body); headers['Content-Type'] = 'application/json' }
  const res = await worker.fetch(new Request('https://api.test' + path, { method, headers, body: payload }), useEnv)
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch { /* a file */ }
  return { status: res.status, json, text }
}
const api = (token, method, path, body, hotel) => call(app, token, method, path, body, hotel)
const cp = (token, method, path, body, hotel) => call(control, token, method, path, body, hotel)
/** The Control Panel as the PRISIM team uses it: signed in as staff, with a hotel picked. */
const staffCp = (hotel, method, path, body) => cp('staff', method, path, body, hotel)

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
  assert.equal((await staffCp('bti', 'POST', '/api/system', { off: true, message: 'BTI closed' })).status, 200)
  assert.equal((await api('bti-admin', 'GET', '/api/system')).json.off, true)
  assert.equal((await api('demo-admin', 'GET', '/api/system')).json.off, false)
  assert.equal((await api('bti-cashier', 'GET', '/api/docs/bills')).status, 503) // BTI staff are stopped...
  assert.equal((await api('demo-admin', 'GET', '/api/docs/bills')).status, 200) // ...demo carries on
  assert.equal((await staffCp('bti', 'POST', '/api/system', { off: false })).json.off, false)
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
  // In the Control Panel, PRISIM staff are refused a hotel still being set up, or one that doesn't exist.
  assert.equal((await staffCp('newbie', 'GET', '/api/permissions')).status, 503)
  assert.equal((await staffCp('ghost', 'GET', '/api/permissions')).status, 403)
})

test("the Control Panel lists and changes only its own hotel's logins", async () => {
  const bti = await staffCp('bti', 'GET', '/api/users')
  assert.deepEqual(bti.json.map((l) => l.email), ['cashier@bti.test', 'owner@bti.test', 'staff@prisim.test'])
  const demo = await staffCp('demo', 'GET', '/api/users')
  assert.deepEqual(demo.json.map((l) => l.email), ['owner@demo.test'])
  // The app's own login list (e.g. "paid to") is limited the same way.
  assert.deepEqual((await api('demo-admin', 'GET', '/api/users')).json.map((l) => l.email), ['owner@demo.test'])
  // Working in demo, BTI's cashier can't be changed, and isn't even shown to exist.
  const steal = await staffCp('demo', 'PATCH', '/api/users/' + btiCashierId, { role: 'admin', branch: 'HO' })
  assert.equal(steal.status, 404)
  assert.equal(users.get(btiCashierId).app_metadata.role, 'cashier')
  // Working in BTI it can, and the login stays in BTI.
  assert.equal((await staffCp('bti', 'PATCH', '/api/users/' + btiCashierId, { role: 'manager' })).status, 200)
  assert.equal(users.get(btiCashierId).app_metadata.role, 'manager')
  assert.equal(users.get(btiCashierId).app_metadata.hotel, 'bti')
})

test('a login created in the Control Panel belongs to the hotel picked there', async () => {
  const made = await staffCp('demo', 'POST', '/api/users', { email: 'cashier@demo.test', password: 'long-enough', role: 'cashier', branch: 'B1' })
  assert.equal(made.status, 200, made.text)
  const u = [...users.values()].find((x) => x.email === 'cashier@demo.test')
  assert.equal(u.app_metadata.hotel, 'demo')
  assert.deepEqual((await staffCp('demo', 'GET', '/api/users')).json.map((l) => l.email), ['cashier@demo.test', 'owner@demo.test'])
  assert.ok(!(await staffCp('bti', 'GET', '/api/users')).json.some((l) => l.email === 'cashier@demo.test'))
})

test("each hotel's activity log holds only its own activity", async () => {
  const bti = await staffCp('bti', 'GET', '/api/activity?days=1')
  const demo = await staffCp('demo', 'GET', '/api/activity?days=1')
  assert.ok(bti.json.events.length > 0 && demo.json.events.length > 0)
  assert.ok(bti.json.events.every((e) => !e.email.endsWith('@demo.test')), 'BTI sees no demo activity')
  assert.ok(demo.json.events.every((e) => !e.email.endsWith('@bti.test')), 'demo sees no BTI activity')
})

test('the module list is the same file in the app and on the server', () => {
  assert.equal(readFileSync(join(backend, 'src/hotelModules.ts'), 'utf8'), readFileSync(join(backend, '../frontend/src/data/hotelModules.ts'), 'utf8'))
})

test("the Control Panel is for the PRISIM team only, and a hotel's own admin is refused", async () => {
  for (const t of ['bti-admin', 'demo-admin', 'bti-cashier']) {
    for (const path of ['/api/me', '/api/hotels', '/api/users', '/api/permissions']) {
      const r = await cp(t, 'GET', path, undefined, 'demo')
      assert.equal(r.status, 403, `${t} ${path}`)
      assert.equal(r.json.notStaff, true)
    }
  }
  // With no team set up at all, nobody gets in (rather than everybody).
  const none = await call(control, 'staff', 'GET', '/api/hotels', undefined, undefined, { ...env, PRISIM_STAFF: '' })
  assert.equal(none.status, 403)
  assert.match(none.json.error, /PRISIM_STAFF/)
})

test('only PRISIM staff can pick a hotel; anyone else stays in their own whatever they send', async () => {
  // A hotel admin asking for another hotel still gets their own.
  const sneaky = await api('demo-admin', 'GET', '/api/docs/bills', undefined, 'bti')
  assert.equal(sneaky.status, 200)
  assert.deepEqual(sneaky.json.map((b) => b.vendor), ['Only at demo'])
  assert.equal((await api('bti-cashier', 'GET', '/api/me', undefined, 'demo')).json.hotel, 'bti')
  // Staff work as the picked hotel's admin, in the app API too.
  const me = await api('staff', 'GET', '/api/me', undefined, 'demo')
  assert.deepEqual([me.json.hotel, me.json.role, me.json.branch, me.json.staff, me.json.hotelName], ['demo', 'admin', 'HO', true, 'Demo Hotel'])
  assert.deepEqual((await api('staff', 'GET', '/api/docs/bills', undefined, 'demo')).json.map((b) => b.vendor), ['Only at demo'])
  assert.deepEqual((await api('staff', 'GET', '/api/docs/bills', undefined, 'bti')).json.map((b) => b.vendor), ['BTI vendor'])
  // No hotel picked: their own login's hotel (BTI here).
  assert.equal((await api('staff', 'GET', '/api/me')).json.hotel, 'bti')
  // Staff can still get into a suspended hotel to look after it; its own people can't.
  assert.equal((await api('staff', 'GET', '/api/docs/bills', undefined, 'paused')).status, 200)
  assert.equal((await staffCp('paused', 'GET', '/api/permissions')).status, 200)
  // A hotel whose database isn't connected can't be entered, but the Control Panel still says who is signed in.
  assert.equal((await api('staff', 'GET', '/api/me', undefined, 'newbie')).status, 503)
  const cpMe = await staffCp('newbie', 'GET', '/api/me')
  assert.equal(cpMe.status, 200)
  assert.equal(cpMe.json.hotel, null)
  assert.match(cpMe.json.hotelError, /still being set up/)
  assert.equal((await staffCp('bti', 'GET', '/api/me')).json.hotelName, "Brahmins' Thatte Idli")
})

test('the hotel list shows every hotel, whether its database is connected, and BTI with its outlets and modules', async () => {
  const list = await staffCp(null, 'GET', '/api/hotels')
  assert.equal(list.status, 200)
  const by = Object.fromEntries(list.json.map((h) => [h.id, h]))
  assert.deepEqual(Object.keys(by).sort(), ['bti', 'demo', 'newbie', 'paused'])
  assert.equal(by.bti.connected, true)
  assert.equal(by.newbie.connected, false)
  assert.equal(by.bti.data.outlets.length, 10)
  assert.deepEqual(by.bti.data.outlets[1], { id: 'B1', name: 'Chandra Layout' })
  assert.equal(by.bti.data.modules.length, 10)
  assert.equal(by.bti.data.gstin, '29AAQFP6766L1Z5', 'details from the first migration are kept')
})

test('adding a hotel registers it in setup, with its first admin login', async () => {
  const add = await staffCp(null, 'POST', '/api/hotels', {
    id: 'Annapurna', name: 'Annapurna Hotels', city: 'Mysuru', gstin: '29abcde1234f1z5',
    outlets: [{ id: 'ck', name: 'Kitchen' }, { id: 'A1', name: 'Saraswathipuram' }],
    modules: ['sales', 'pos', 'nonsense'],
    admin: { email: 'Owner@Annapurna.test', name: 'Owner', password: 'long-enough-pw' },
  })
  assert.equal(add.status, 200, add.text)
  const h = add.json.hotel
  assert.deepEqual([h.id, h.status, h.dbBinding, h.filesBinding, h.connected], ['annapurna', 'setup', 'DB_ANNAPURNA', 'FILES_ANNAPURNA', false])
  assert.deepEqual(h.data.outlets, [{ id: 'CK', name: 'Kitchen' }, { id: 'A1', name: 'Saraswathipuram' }])
  assert.deepEqual(h.data.modules, ['accounting', 'sales', 'pos'], 'accounting is always on; unknown modules are dropped')
  assert.equal(h.data.gstin, '29ABCDE1234F1Z5')
  const owner = [...users.values()].find((u) => u.email === 'owner@annapurna.test')
  assert.deepEqual(owner.app_metadata, { role: 'admin', branch: 'HO', hotel: 'annapurna' })
  // Its admin can't use PRISIM until the setup command has connected its database.
  tokens.set('annapurna-admin', owner.id)
  const early = await api('annapurna-admin', 'GET', '/api/me')
  assert.equal(early.status, 503)
  assert.equal(early.json.setup, true)
  // And it can't be switched on before then.
  const on = await staffCp(null, 'PATCH', '/api/hotels/annapurna', { status: 'active' })
  assert.equal(on.status, 409)
  assert.match(on.json.error, /npm run add-hotel -- annapurna/)
  const log = await staffCp(null, 'GET', '/api/hotels/annapurna/log')
  assert.equal(log.json.length, 1)
  assert.equal(log.json[0].email, 'staff@prisim.test')
  assert.match(log.json[0].detail, /admin owner@annapurna.test/)
})

test('a hotel is refused when its code or details are wrong, and nothing is left half made', async () => {
  const base = { name: 'X Hotel', outlets: [{ id: 'CK', name: 'Kitchen' }], admin: { email: 'x@x.test', password: 'long-enough-pw' } }
  const bad = async (body, status, match) => {
    const r = await staffCp(null, 'POST', '/api/hotels', { ...base, ...body })
    assert.equal(r.status, status, JSON.stringify(body) + ' ' + r.text)
    assert.match(r.json.error, match)
  }
  await bad({ id: 'bti' }, 409, /already a hotel/)
  await bad({ id: 'paused' }, 409, /already a hotel/)
  await bad({ id: 'demo' }, 400, /kept for PRISIM/)
  await bad({ id: 'platform' }, 400, /kept for PRISIM/)
  await bad({ id: '1hotel' }, 400, /2 to 20 lowercase/)
  await bad({ id: 'x' }, 400, /2 to 20 lowercase/)
  await bad({ id: 'xhotel', name: '' }, 400, /hotel's name/)
  await bad({ id: 'xhotel', outlets: [] }, 400, /at least one outlet/)
  await bad({ id: 'xhotel', outlets: [{ id: 'HO', name: 'Head' }] }, 400, /not HO/)
  await bad({ id: 'xhotel', outlets: [{ id: 'B1', name: 'a' }, { id: 'b1', name: 'b' }] }, 400, /Two outlets/)
  await bad({ id: 'xhotel', gstin: '12345' }, 400, /GSTIN/)
  await bad({ id: 'xhotel', admin: { email: 'x@x.test', password: 'short' } }, 400, /at least 8/)
  // The admin's email already has a login: the hotel isn't kept either.
  await bad({ id: 'xhotel', admin: { email: 'owner@demo.test', password: 'long-enough-pw' } }, 400, /already exists/)
  assert.ok(!(await staffCp(null, 'GET', '/api/hotels')).json.some((h) => h.id === 'xhotel'))
})

test('suspending a hotel stops its people within half a minute, and reactivating lets them back', async (t) => {
  // The app API looks each hotel up again every 30 seconds: move its clock on rather than wait.
  const start = Date.now()
  mock.timers.enable({ apis: ['Date'], now: start })
  const later = (s) => mock.timers.setTime(start + s * 1000)
  t.after(() => mock.timers.reset())
  const off = await staffCp(null, 'PATCH', '/api/hotels/demo', { status: 'suspended' })
  assert.equal(off.json.status, 'suspended')
  later(31)
  const stopped = await api('demo-admin', 'GET', '/api/docs/bills')
  assert.equal(stopped.status, 403)
  assert.equal(stopped.json.suspended, true)
  assert.equal((await api('bti-admin', 'GET', '/api/docs/bills')).status, 200, 'other hotels carry on')
  assert.equal((await staffCp(null, 'PATCH', '/api/hotels/demo', { status: 'active' })).json.status, 'active')
  later(62)
  assert.equal((await api('demo-admin', 'GET', '/api/docs/bills')).status, 200)
  assert.equal((await staffCp(null, 'PATCH', '/api/hotels/demo', { status: 'deleted' })).status, 400)
  const log = (await staffCp(null, 'GET', '/api/hotels/demo/log')).json.map((l) => l.detail)
  assert.deepEqual(log, ['reactivated', 'suspended'])
})

test("changing a hotel's details, outlets and modules keeps the rest, and is logged", async () => {
  const r = await staffCp(null, 'PATCH', '/api/hotels/bti', { modules: ['sales', 'kitchen'], phone: '080 1234 5678' })
  assert.equal(r.status, 200, r.text)
  assert.deepEqual(r.json.data.modules, ['accounting', 'sales', 'kitchen'])
  assert.equal(r.json.data.phone, '080 1234 5678')
  assert.equal(r.json.data.outlets.length, 10, 'outlets untouched')
  assert.equal(r.json.data.legalName, 'PEP Hospitality and Services LLP')
  assert.equal(r.json.status, 'active')
  const log = (await staffCp(null, 'GET', '/api/hotels/bti/log')).json
  assert.match(log[0].detail, /modules off expenses, purchases, billreading, aggregators, payroll, pos, gst/)
  assert.match(log[0].detail, /phone: 080 1234 5678/)
  assert.equal((await staffCp(null, 'PATCH', '/api/hotels/bti', { outlets: [{ id: 'CK', name: '' }] })).status, 400)
  assert.equal((await staffCp(null, 'PATCH', '/api/hotels/nope', { name: 'Nope' })).status, 404)
  // Put BTI back as it was.
  const all = ['accounting', 'sales', 'expenses', 'purchases', 'billreading', 'kitchen', 'aggregators', 'payroll', 'pos', 'gst']
  assert.deepEqual((await staffCp(null, 'PATCH', '/api/hotels/bti', { modules: all })).json.data.modules, all)
})

test("the app is told its hotel's name, details, outlets and modules", async () => {
  const bti = (await api('bti-cashier', 'GET', '/api/me')).json.hotelInfo
  assert.equal(bti.name, "Brahmins' Thatte Idli")
  assert.equal(bti.gstin, '29AAQFP6766L1Z5')
  assert.equal(bti.outlets.length, 10)
  assert.equal(bti.modules.length, 10)
  const demo = (await api('demo-admin', 'GET', '/api/me')).json.hotelInfo
  assert.deepEqual([demo.name, demo.outlets, demo.modules], ['Demo Hotel', null, null], 'nothing recorded: the app keeps its own list, and every module')
  assert.equal((await api('staff', 'GET', '/api/me', undefined, 'demo')).json.hotelInfo.name, 'Demo Hotel')
})

test("a module switched off for a hotel is refused by the server for that hotel only", async (t) => {
  // Demo keeps accounting and sales: no central kitchen, no bill reading, no POS.
  assert.equal((await staffCp(null, 'PATCH', '/api/hotels/demo', { modules: ['sales'] })).status, 200)
  const start = Date.now() + 200_000 // past every hotel lookup cached by the tests before
  mock.timers.enable({ apis: ['Date'], now: start })
  t.after(() => mock.timers.reset())
  const indent = { branch: 'B1', date: '2026-12-24', items: [] }
  const refused = await api('demo-admin', 'PUT', '/api/docs/indents/IN-1', indent)
  assert.equal(refused.status, 403)
  assert.equal((await api('demo-admin', 'PUT', '/api/docs/bills/BL-9', { vendor: 'x', branch: 'B1' })).status, 403)
  const pos = await api('demo-admin', 'GET', '/api/pos/config')
  assert.equal(pos.status, 403)
  assert.equal(pos.json.module, 'pos')
  assert.equal((await api('staff', 'GET', '/api/pos/config', undefined, 'demo')).status, 403, 'PRISIM staff too: it is the hotel that lacks it')
  // What demo still has works, and BTI has everything.
  assert.equal((await api('demo-admin', 'PUT', '/api/docs/dayEntries/D-1', { branch: 'B1', date: '2026-12-24' })).status, 200)
  assert.equal((await api('bti-admin', 'PUT', '/api/docs/indents/IN-1', indent)).status, 200)
  assert.equal((await api('bti-admin', 'GET', '/api/pos/config')).status, 200)
  // Switched back on: allowed again once the app looks the hotel up again.
  assert.equal((await staffCp(null, 'PATCH', '/api/hotels/demo', { modules: ['sales', 'kitchen', 'billreading', 'pos'] })).status, 200)
  mock.timers.setTime(start + 31_000)
  assert.equal((await api('demo-admin', 'PUT', '/api/docs/indents/IN-1', indent)).status, 200)
  assert.equal((await api('demo-admin', 'GET', '/api/pos/config')).status, 200)
})

test("a login can only be tied to head office or one of its hotel's own outlets", async () => {
  const bad = await staffCp('bti', 'POST', '/api/users', { email: 'far@bti.test', password: 'long-enough', role: 'cashier', branch: 'Z9' })
  assert.equal(bad.status, 400)
  assert.match(bad.json.error, /Z9 isn't one of Brahmins' Thatte Idli's outlets/)
  assert.equal((await staffCp('bti', 'PATCH', '/api/users/' + btiCashierId, { branch: 'Z9' })).status, 400)
  assert.equal((await staffCp('bti', 'PATCH', '/api/users/' + btiCashierId, { branch: 'B2' })).status, 200)
  // Demo has no outlet list recorded, so any outlet code is taken there.
  assert.equal((await staffCp('demo', 'POST', '/api/users', { email: 'far@demo.test', password: 'long-enough', role: 'cashier', branch: 'Z9' })).status, 200)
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
