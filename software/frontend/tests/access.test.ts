import './setup'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import worker, { type Env } from '../../backend/src/index'
import controlWorker from '../../../control-panel/backend/src/index'
import * as server from '../../backend/src/permissions'
import { actionsFor, type OutletAccess } from '../src/data/access'
import { DEFAULT_PERMISSIONS, MODULES, ROLES } from '../src/data/mock'
import { PLATFORM } from './stubs/platform'

// Central Kitchen and outlet access, checked against the real API code with a small in-memory database.
// Both Workers run here: the BTI app API, and the Control Panel API for changes to logins, permissions and the switch.

type Row = { kind: string; id: string; branch: string | null; data: string }
let docs: Row[] = []
const settings = new Map<string, { value: string; updated_at: string; updated_by: string }>()

/** Understands only the few statements these tests reach; anything else fails loudly. */
const DB = {
  prepare(sql: string) {
    let a: (string | null)[] = []
    const stmt = {
      bind(...args: (string | null)[]) { a = args; return stmt },
      async first() {
        if (sql.includes('FROM settings')) return settings.get(a[0]!) ?? null
        if (sql.includes('FROM docs')) return docs.find((d) => d.kind === a[0] && d.id === a[1]) ?? null
        throw new Error('Unexpected SQL: ' + sql)
      },
      async all() {
        if (!sql.startsWith('SELECT data FROM docs')) throw new Error('Unexpected SQL: ' + sql)
        const shared = sql.includes('branch IS NULL')
        const limited = sql.includes('branch = ?')
        return { results: docs.filter((d) => d.kind === a[0] && (!limited || d.branch === a[1] || (shared && d.branch === null))) }
      },
      async run() {
        if (sql.includes('INTO audit_log')) return
        if (sql.includes('INTO settings')) { settings.set(a[0]!, { value: a[1]!, updated_at: a[2]!, updated_by: a[3]! }); return }
        if (sql.includes('INTO docs')) {
          docs = [...docs.filter((d) => !(d.kind === a[0] && d.id === a[1])), { kind: a[0]!, id: a[1]!, branch: a[2], data: a[4]! }]
          return
        }
        if (sql.startsWith('DELETE FROM docs')) { docs = docs.filter((d) => !(d.kind === a[0] && d.id === a[1])); return }
        throw new Error('Unexpected SQL: ' + sql)
      },
    }
    return stmt
  },
}
// The Control Panel is for the PRISIM team: here, the Central Kitchen admin logins (as BTI's admins were before).
const env = {
  DB, FILES: {}, PLATFORM, SUPABASE_URL: 'https://auth.test', SUPABASE_PUBLISHABLE_KEY: 'k', SUPABASE_SECRET_KEY: 's', ALLOWED_ORIGINS: '',
  PRISIM_STAFF: 'admin@CK.test,admin@HO.test',
} as unknown as Env

// Stands in for Supabase: the token is "role@branch". Nothing leaves this computer.
const UUID = '00000000-0000-0000-0000-000000000001'
let target = { role: 'manager', branch: 'B1' } // the login being changed in the Users tests
let sbWrites = 0
globalThis.fetch = (async (url: string, init?: RequestInit) => {
  if (String(url).endsWith('/auth/v1/user')) {
    const [role, branch] = new Headers(init?.headers).get('Authorization')!.replace('Bearer ', '').split('@')
    return Response.json({ id: `${role}-${branch}`, email: `${role}@${branch}.test`, app_metadata: { role, branch } })
  }
  if (String(url).includes('/auth/v1/admin/users')) {
    if (init?.method === 'POST' || init?.method === 'PUT') { sbWrites++; return Response.json({ id: UUID, ...JSON.parse(String(init.body)) }) }
    return Response.json({ id: UUID, email: 'x@test.in', app_metadata: target })
  }
  throw new Error('Unexpected request: ' + url)
}) as typeof fetch

/** Changes to logins, permissions, outlet access and the dashboards switch, and the activity log, go to the Control Panel API. */
const forControl = (method: string, path: string) => (method !== 'GET' && /^\/api\/(system|permissions|users)/.test(path)) || path.startsWith('/api/activity')
async function call(who: string, method: string, path: string, body?: unknown) {
  const res = await (forControl(method, path) ? controlWorker : worker).fetch(new Request('https://api.test' + path, {
    method, headers: { Authorization: 'Bearer ' + who }, body: body === undefined ? undefined : JSON.stringify(body),
  }), env)
  return { status: res.status, body: (await res.json()) as any }
}
const ids = async (who: string, kind: string) => ((await call(who, 'GET', '/api/docs/' + kind)).body as { id: string }[]).map((d) => d.id).sort()
const row = (kind: string, id: string, branch: string | null): Row => ({ kind, id, branch, data: JSON.stringify({ id, branch }) })

function reset() {
  docs = [
    row('dayEntries', 'e1', 'B1'), row('dayEntries', 'e2', 'B2'), row('dayEntries', 'eck', 'CK'),
    row('indents', 'i1', 'B1'), row('indents', 'i2', 'B2'),
    row('bankLines', 'bank', null), row('uploads', 'statement', null), row('ledgers', 'Rent', null), row('settlements', 's1', 'B1'),
  ]
}
const assign = async (a: OutletAccess) => assert.equal((await call('admin@CK', 'PUT', '/api/permissions/outlets', a)).status, 200)

test('Central Kitchen (and older Head Office) admins see every outlet', async () => {
  reset()
  for (const who of ['admin@CK', 'admin@HO']) {
    assert.deepEqual(await ids(who, 'dayEntries'), ['e1', 'e2', 'eck'])
    assert.deepEqual(await ids(who, 'bankLines'), ['bank'])
  }
})

test('Central Kitchen staff reach every outlet, but only what their role allows', async () => {
  reset()
  assert.deepEqual(await ids('kitchen@CK', 'indents'), ['i1', 'i2'])
  assert.deepEqual(await ids('kitchen@CK', 'bankLines'), [])
  assert.equal((await call('kitchen@CK', 'PUT', '/api/docs/indents/i1', { branch: 'B1' })).status, 200)
  assert.equal((await call('kitchen@CK', 'PUT', '/api/permissions/outlets', {})).status, 403)
  assert.equal((await call('kitchen@CK', 'GET', '/api/users')).status, 403)
})

test('An outlet sees only its own records, never company bank records', async () => {
  reset()
  assert.deepEqual(await ids('manager@B1', 'dayEntries'), ['e1'])
  assert.deepEqual(await ids('accountant@B1', 'dayEntries'), ['e1'])
  assert.deepEqual(await ids('accountant@B1', 'settlements'), ['s1'])
  assert.deepEqual(await ids('accountant@B1', 'bankLines'), [])
  assert.deepEqual(await ids('accountant@B1', 'uploads'), [])
  assert.deepEqual(await ids('accountant@B1', 'ledgers'), ['Rent'])
})

test('Reading follows the role too', async () => {
  reset()
  assert.deepEqual(await ids('cashier@B1', 'settlements'), [])
  assert.deepEqual(await ids('cashier@B1', 'indents'), [])
  assert.deepEqual(await ids('cashier@B1', 'dayEntries'), ['e1'])
})

test('An outlet changes only its own records', async () => {
  reset()
  const put = async (path: string, doc: unknown) => (await call('accountant@B1', 'PUT', '/api/docs/' + path, doc)).status
  assert.equal(await put('dayEntries/new', { branch: 'B1' }), 200)
  assert.equal(await put('dayEntries/new2', { branch: 'B2' }), 403)
  assert.equal(await put('dayEntries/e2', { branch: 'B1' }), 403, 'taking over another outlet\'s record')
  assert.equal(await put('bankLines/bank', { branch: 'B1' }), 403, 'taking over a company record')
  assert.equal(await put('bankLines/b9', {}), 403)
  assert.equal(await put('company/main', {}), 403)
  assert.equal(await put('ledgers/New vendor', {}), 200)
  assert.equal((await call('accountant@B1', 'DELETE', '/api/docs/ledgers/Rent')).status, 403)
  assert.equal((await call('admin@CK', 'DELETE', '/api/docs/ledgers/Rent')).status, 200)
})

test('Control Panel records: only admins change them; staff pay is kept from cashiers and other outlets', async () => {
  reset()
  const put = async (who: string, path: string, doc: unknown) => (await call(who, 'PUT', '/api/docs/' + path, doc)).status
  // Outlet details and company settings: admins only. Deduction rules: whoever has Deductions: edit.
  assert.equal(await put('admin@CK', 'outletInfo/B1', { branch: 'B1', phone: '080' }), 200)
  assert.equal(await put('admin@CK', 'controlSettings/purchase-rules', { rules: {} }), 200)
  assert.equal(await put('admin@CK', 'payrollRules/deductions', { pfPct: 12 }), 200)
  assert.equal(await put('manager@B1', 'outletInfo/B1', { branch: 'B1' }), 403)
  assert.equal(await put('cashier@B1', 'controlSettings/connections', { list: [] }), 403)
  assert.equal(await put('accountant@CK', 'payrollRules/deductions', { pfPct: 12 }), 200, 'the Accountant role has Deductions: edit')
  assert.equal(await put('manager@B1', 'payrollRules/deductions', { pfPct: 0 }), 403)
  // Staff and payroll.
  assert.equal(await put('admin@CK', 'employees/EMP-1', { branch: 'B1', basic: 14000 }), 200)
  assert.equal(await put('admin@CK', 'employees/EMP-2', { branch: 'B2', basic: 15000 }), 200)
  assert.equal(await put('admin@CK', 'payrolls/2026-11', { status: 'approved' }), 200)
  assert.equal(await put('cashier@B1', 'employees/EMP-3', { branch: 'B1', basic: 99999 }), 403)
  assert.equal(await put('manager@B1', 'payrolls/2026-11', { status: 'paid' }), 403)
  assert.deepEqual(await ids('cashier@B1', 'employees'), [], 'a cashier never sees salaries')
  assert.deepEqual(await ids('manager@B1', 'employees'), ['EMP-1'], 'a manager sees only the staff of their own outlet')
  assert.deepEqual(await ids('admin@CK', 'employees'), ['EMP-1', 'EMP-2'])
  // An outlet reads its own details (bill reading switch, store IDs), not another outlet's.
  assert.equal(await put('admin@CK', 'outletInfo/B2', { branch: 'B2' }), 200)
  assert.deepEqual(await ids('manager@B1', 'outletInfo'), ['B1'])
})

test('Purchase orders: approval follows the amount limits, steps go in order, approved figures are locked', async () => {
  reset()
  const put = async (who: string, id: string, doc: Record<string, unknown>) => (await call(who, 'PUT', '/api/docs/purchaseOrders/' + id, doc))
  const po = (status: string, rate: number, extra: Record<string, unknown> = {}) => ({ branch: 'CK', vendor: 'Sri Traders', basket: 0, lines: [{ item: 'Rice', qty: 10, rate }], status, ...extra })
  // Limits from the Control Panel: manager up to 10,000, accountant up to 50,000.
  assert.equal((await call('admin@CK', 'PUT', '/api/docs/controlSettings/purchase-rules', { rules: { managerLimit: 10000, accountantLimit: 50000 } })).status, 200)

  assert.equal((await put('kitchen@CK', 'PO-1', po('draft', 500))).status, 200, 'the kitchen raises a draft')
  assert.equal((await put('kitchen@CK', 'PO-1', po('pending', 500))).status, 200)
  assert.equal((await put('kitchen@CK', 'PO-1', po('approved', 500))).status, 409, 'the kitchen cannot approve')
  assert.equal((await put('manager@CK', 'PO-1', po('approved', 500))).status, 200, 'a manager approves ₹5,000')

  assert.equal((await put('kitchen@CK', 'PO-2', po('pending', 2000))).status, 200)
  assert.equal((await put('manager@CK', 'PO-2', po('approved', 2000))).status, 409, 'a manager cannot approve ₹20,000')
  assert.equal((await put('accountant@CK', 'PO-2', po('approved', 2000))).status, 200)

  assert.equal((await put('kitchen@CK', 'PO-3', po('pending', 6000))).status, 200)
  assert.equal((await put('accountant@CK', 'PO-3', po('approved', 6000))).status, 409, 'an accountant cannot approve ₹60,000')
  assert.equal((await put('admin@B1', 'PO-3', po('approved', 6000))).status, 403, 'an outlet login cannot touch a Central Kitchen PO')
  assert.equal((await put('admin@CK', 'PO-3', po('approved', 6000))).status, 200)

  assert.equal((await put('kitchen@CK', 'PO-1', po('sent', 900))).status, 409, 'approved figures are locked')
  assert.equal((await put('kitchen@CK', 'PO-1', po('billed', 500))).status, 409, 'steps cannot be skipped')
  assert.equal((await put('kitchen@CK', 'PO-1', po('sent', 500))).status, 200)
  assert.equal((await put('kitchen@CK', 'PO-1', po('received', 500))).status, 200)
  assert.equal((await put('kitchen@CK', 'PO-1', po('billed', 500))).status, 200)
  assert.equal((await put('admin@CK', 'PO-1', po('draft', 500))).status, 409, 'a billed PO stays billed')
  assert.equal((await put('admin@CK', 'PO-4', po('approved', 100))).status, 200, 'an admin may raise and approve at once')
  assert.equal((await call('admin@CK', 'DELETE', '/api/docs/purchaseOrders/PO-4')).status, 409, 'only drafts can be deleted')
})

test('Outlet access hides or makes view-only, for that outlet alone, on the server', async () => {
  reset()
  const save = async (who: string, branch: string) => (await call(who, 'PUT', '/api/docs/indents/x' + branch, { branch })).status
  assert.equal(await save('manager@B1', 'B1'), 200)
  await assign({ B1: { indent: 'view' } })
  assert.equal(await save('manager@B1', 'B1'), 403)
  assert.ok((await ids('manager@B1', 'indents')).includes('i1'))
  await assign({ B1: { indent: 'none', purchase: 'none' } })
  assert.deepEqual(await ids('manager@B1', 'indents'), [])
  assert.equal(await save('manager@B2', 'B2'), 200, 'other outlets unchanged')
  assert.ok((await ids('admin@CK', 'indents')).includes('i1'), 'Central Kitchen unchanged')
  const seen = (await call('manager@B2', 'GET', '/api/permissions')).body.outlets
  assert.deepEqual(Object.keys(seen), ['B2'], 'an outlet is not told other outlets\' settings')
  await assign({})
})

test('Outlet access never adds rights, and only Central Kitchen admins can change it', async () => {
  const cleaned = server.cleanOutletAccess({ B1: { salary: 'full', users: 'view', sales: 'none' }, CK: { sales: 'none' }, HO: { sales: 'none' } })
  assert.deepEqual(cleaned, { B1: { sales: 'none' } })
  for (const who of ['manager@B1', 'admin@B1', 'accountant@CK']) assert.equal((await call(who, 'PUT', '/api/permissions/outlets', {})).status, 403, who)
})

test('An Admin login tied to an outlet works as its Manager', async () => {
  reset()
  assert.equal((await call('admin@B1', 'GET', '/api/me')).body.role, 'manager')
  assert.equal((await call('admin@B1', 'GET', '/api/users')).status, 403)
  assert.equal((await call('admin@B1', 'POST', '/api/system', { off: true })).status, 403)
  assert.deepEqual(await ids('admin@B1', 'dayEntries'), ['e1'])
})

test('Admin can only be given at the Central Kitchen, and a place must be picked', async () => {
  const add = async (role: string, branch?: string) => (await call('admin@CK', 'POST', '/api/users', { email: 'x@test.in', password: 'long-enough', role, branch })).status
  sbWrites = 0
  assert.equal(await add('admin', 'B1'), 400)
  assert.equal(await add('cashier'), 400)
  assert.equal(await add('cashier', ''), 400)
  assert.equal(sbWrites, 0, 'nothing was created')
  assert.equal(await add('admin', 'CK'), 200)
  assert.equal(await add('manager', 'B1'), 200)

  const change = async (patch: unknown) => (await call('admin@CK', 'PATCH', '/api/users/' + UUID, patch)).status
  target = { role: 'manager', branch: 'B1' }
  assert.equal(await change({ role: 'admin' }), 400)
  target = { role: 'admin', branch: 'CK' }
  assert.equal(await change({ branch: 'B1' }), 400)
  target = { role: 'admin', branch: 'B1' } // saved before this rule: either fix works
  assert.equal(await change({ branch: 'CK' }), 200)
  assert.equal(await change({ role: 'manager' }), 200)
})

test('Every record type has a read rule', () => {
  assert.deepEqual(Object.keys(server.READ_RULES).sort(), Object.keys(server.KIND_RULES).sort())
})

test('The dashboard and the server agree on every role, place and module', () => {
  const access: OutletAccess = { B1: { sales: 'none', indent: 'view', expenses: 'view' } }
  assert.deepEqual(DEFAULT_PERMISSIONS, server.DEFAULT_MATRIX)
  for (const r of ROLES) for (const branch of ['CK', 'HO', 'B1', 'B2']) {
    const rights = server.rightsFor(server.DEFAULT_MATRIX, access, r.id, branch)
    for (const m of MODULES) {
      assert.deepEqual(actionsFor(DEFAULT_PERMISSIONS, access, r.id, server.outletOf(branch), m.id), rights[m.id], `${r.id} at ${branch}: ${m.id}`)
    }
  }
})

test('the app API only reads settings: changes to logins, permissions and the switch go through the Control Panel API', async () => {
  const app = async (method: string, path: string, body?: unknown) => (await worker.fetch(new Request('https://api.test' + path, {
    method, headers: { Authorization: 'Bearer admin@CK' }, body: body === undefined ? undefined : JSON.stringify(body),
  }), env)).status
  assert.equal(await app('PUT', '/api/permissions', DEFAULT_PERMISSIONS), 405)
  assert.equal(await app('PUT', '/api/permissions/outlets', {}), 405)
  assert.equal(await app('POST', '/api/system', { off: true }), 405)
  assert.equal(await app('POST', '/api/users', { email: 'x@test.in' }), 405)
  assert.equal(await app('GET', '/api/permissions'), 200)
  assert.equal(await app('GET', '/api/system'), 200)
  // The Control Panel API is for Central Kitchen admins only.
  for (const who of ['accountant@CK', 'auditor@CK', 'admin@B1']) {
    const r = await controlWorker.fetch(new Request('https://api.test/api/permissions', { headers: { Authorization: 'Bearer ' + who } }), env)
    assert.equal(r.status, 403, who)
  }
})

test('Slips and voice messages: cashiers and managers can store their files; only bill readers use Sarvam', async () => {
  reset()
  const stored: string[] = []
  ;(env as unknown as { FILES: unknown }).FILES = { put: async (key: string) => { stored.push(key) } }
  for (const who of ['cashier@B1', 'manager@B1', 'accountant@CK', 'kitchen@CK']) {
    const r = await call(who, 'POST', '/api/files', 'slip')
    assert.equal(r.status, 200, who + ' stores a file')
    assert.match(r.body.key, /^bills\//)
  }
  assert.equal(stored.length, 4)
  assert.equal((await call('auditor@CK', 'POST', '/api/files', 'slip')).status, 403, 'the auditor only views')
  assert.equal((await call('cashier@B1', 'POST', '/api/read-bill', 'bill')).status, 403, 'Sarvam stays with bill readers')
  assert.equal((await call('manager@B1', 'POST', '/api/read-bill', 'bill')).status, 403)
})
