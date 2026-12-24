import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Activity, KeyRound, Plus, RefreshCw, UserCheck, UserX } from 'lucide-react'
import { Badge, Button, Card, Field, PageHeader, Table, inputCls } from '@bti/components/ui'
import { useApp } from '@bti/context/AppContext'
import { useAuth } from '@bti/context/AuthContext'
import { outletOf } from '@bti/data/access'
import { BRANCHES, ROLES, branchName, type RoleId } from '@bti/data/mock'
import { fmtDateTime } from '@bti/data/entries'
import { API_ON } from '@bti/lib/api'
import { createLogin, listLogins, updateLogin, type Login } from '../lib/controlApi'

const blank = { name: '', email: '', role: 'cashier' as RoleId, branch: '', password: '' }

/** Roles a login there can have: Admin, the main account, exists only at the Central Kitchen. */
const rolesAt = (branch: string) => ROLES.filter((r) => r.id !== 'admin' || !outletOf(branch))
/** Older Central Kitchen logins are saved as HO (Head Office): the same thing, shown as one choice. */
const placeOf = (branch: string) => outletOf(branch) ?? 'CK'

/** A random temporary password the admin can pass on. */
function tempPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
  const a = crypto.getRandomValues(new Uint32Array(10))
  return 'Bti-' + [...a].map((n) => chars[n % chars.length]).join('')
}

// Real logins (Supabase), managed through the BTI API. Role and branch decide what each login can see and change.
export default function Users() {
  const { can } = useApp()
  const auth = useAuth()
  const edit = can('users', 'edit')
  const [users, setUsers] = useState<Login[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [nu, setNu] = useState(blank)
  const [busy, setBusy] = useState<string | null>(null)
  const [pwFor, setPwFor] = useState<Login | null>(null)
  const [pw, setPw] = useState('')

  const load = useCallback(() => {
    if (!API_ON) return
    setError(null)
    listLogins().then(setUsers).catch((e: Error) => { setUsers([]); setError(e.message) })
  }, [])
  useEffect(load, [load])

  const run = async (key: string, job: () => Promise<Login>, done: (l: Login) => string) => {
    setBusy(key)
    setError(null)
    setNotice(null)
    try {
      const l = await job()
      setUsers((us) => (us?.some((u) => u.id === l.id) ? us.map((u) => (u.id === l.id ? l : u)) : [...(us ?? []), l]))
      setNotice(done(l))
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      return false
    } finally {
      setBusy(null)
    }
  }

  const add = async () => {
    const ok = await run('add', () => createLogin(nu), (l) =>
      `Login created for ${l.email}. Give them this temporary password: ${nu.password} (they sign in at the PRISIM dashboard with their email).`)
    if (ok) { setNu(blank); setAdding(false) }
  }

  if (!API_ON) {
    return (
      <>
        <PageHeader title="Users & Login" subtitle="Who can sign in, their role and branch" />
        <Card><p className="text-sm text-slate-600">Logins are managed in the cloud. Sign in with the cloud turned on to add or change logins.</p></Card>
      </>
    )
  }

  const active = users?.filter((u) => u.active).length ?? 0
  // What still stops "Create login", in the order the boxes appear, so the page can say it instead of a silent grey button.
  const missing = [
    !nu.email.trim() ? 'enter the email' : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nu.email.trim()) ? 'check the email (it looks incomplete)' : null,
    !nu.branch ? 'pick where this person works ("Works in")' : null,
    nu.password.length < 8 ? `make the password at least 8 characters (${8 - nu.password.length} more)` : null,
  ].filter((m): m is string => !!m)
  const need = (bad: boolean) => (bad ? ' !border-amber-400 !bg-amber-50' : '')
  return (
    <>
      <PageHeader
        title="Users & Login"
        subtitle="Create logins, set each person's role and branch, turn a login off, or set a new password"
        actions={<>
          <Button variant="secondary" icon={RefreshCw} onClick={load}>Refresh</Button>
          {can('users', 'create') && <Button icon={Plus} onClick={() => { setAdding(true); setNu({ ...blank, password: tempPassword() }) }}>Add login</Button>}
        </>}
      />
      {notice && <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800" role="status">{notice}</p>}
      {error && <p className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert">{error}</p>}

      {adding && (
        <Card title="New login" className="mb-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Field label="Full name"><input autoFocus className={inputCls} value={nu.name} onChange={(e) => setNu({ ...nu, name: e.target.value })} /></Field>
            <Field label="Email (used to sign in)"><input type="email" className={inputCls + need(!nu.email.trim())} value={nu.email} onChange={(e) => setNu({ ...nu, email: e.target.value })} /></Field>
            <Field label="Role">
              <select aria-label="New login role" className={inputCls} value={nu.role} onChange={(e) => setNu({ ...nu, role: e.target.value as RoleId })}>
                {rolesAt(nu.branch).map((r) => <option key={r.id} value={r.id}>{r.id === 'admin' ? 'Admin (main account)' : r.name}</option>)}
              </select>
            </Field>
            <Field label="Works in">
              <select aria-label="New login branch" className={inputCls + need(!nu.branch)} value={nu.branch}
                onChange={(e) => setNu({ ...nu, branch: e.target.value, role: outletOf(e.target.value) && nu.role === 'admin' ? 'manager' : nu.role })}>
                <option value="" disabled>Pick one…</option>
                {BRANCHES.map((b) => <option key={b.id} value={b.id}>{b.id === 'CK' ? `${b.name} (every outlet)` : `${b.name} only`}</option>)}
              </select>
            </Field>
            <Field label="Temporary password (8+ characters)"><input className={inputCls + ' font-mono' + need(nu.password.length < 8)} value={nu.password} onChange={(e) => setNu({ ...nu, password: e.target.value })} /></Field>
          </div>
          <p className="mt-2 text-xs text-slate-500">{ROLES.find((r) => r.id === nu.role)?.desc}. {!nu.branch ? 'Pick where this person works.' : outletOf(nu.branch) ? `${branchName(nu.branch)} only, limited by its outlet access.` : 'Works across every outlet.'}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button disabled={busy === 'add' || missing.length > 0} title={missing.length ? `To create the login: ${missing.join('; ')}` : undefined} onClick={() => void add()}>{busy === 'add' ? 'Creating…' : 'Create login'}</Button>
            <Button variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
            {missing.length > 0 && <p className="text-sm text-amber-700" role="status" data-testid="login-missing">To create the login: {missing.join('; ')}.</p>}
          </div>
        </Card>
      )}

      {pwFor && (
        <Card title={`New password for ${pwFor.email}`} className="mb-4">
          <div className="flex flex-wrap items-end gap-2">
            <Field label="New password (8+ characters)"><input className={inputCls + ' font-mono'} value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
            <Button disabled={pw.length < 8 || busy === 'pw'} onClick={() => void run('pw', () => updateLogin(pwFor.id, { password: pw }), (l) => `Password changed for ${l.email}. New password: ${pw}`).then((ok) => { if (ok) setPwFor(null) })}>Set password</Button>
            <Button variant="ghost" onClick={() => setPwFor(null)}>Cancel</Button>
          </div>
        </Card>
      )}

      <Card pad={false} title={users ? `${users.length} logins · ${active} active` : 'Loading logins…'}>
        <Table head={['Person', 'Role', 'Works in', 'Last signed in', 'Status', '']}>
          {(users ?? []).map((u) => {
            const me = u.email === auth.email
            const misplaced = u.role === 'admin' && !!outletOf(u.branch)
            return (
              <tr key={u.id} className={u.active ? '' : 'opacity-60'}>
                <td><p className="font-medium text-slate-900">{u.name || u.email.split('@')[0]}{me && <span className="ml-1.5 text-xs text-brand-600">(you)</span>}</p><p className="text-xs text-slate-500">{u.email}</p></td>
                <td>
                  <select aria-label={`Role of ${u.email}`} className={inputCls + ' !w-auto !py-1'} disabled={!edit || me || !!busy} value={u.role}
                    onChange={(e) => void run(u.id, () => updateLogin(u.id, { role: e.target.value }), (l) => `${l.email} is now ${ROLES.find((r) => r.id === l.role)?.name}.`)}>
                    {(misplaced ? ROLES : rolesAt(u.branch)).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                  {misplaced && <span className="mt-1 block text-xs text-amber-700">Works as Manager: Admin is only for the Central Kitchen.</span>}
                </td>
                <td>
                  <select aria-label={`Branch of ${u.email}`} className={inputCls + ' !w-auto !py-1'} disabled={!edit || me || !!busy} value={placeOf(u.branch)}
                    onChange={(e) => void run(u.id, () => updateLogin(u.id, { branch: e.target.value }), (l) => `${l.email} now works in ${outletOf(l.branch) ? branchName(l.branch) : 'the Central Kitchen (every outlet)'}.`)}>
                    {BRANCHES.map((b) => <option key={b.id} value={b.id} disabled={u.role === 'admin' && !!outletOf(b.id)}>{b.id === 'CK' ? `${b.name} (every outlet)` : b.name}</option>)}
                  </select>
                </td>
                <td className="text-slate-500">{u.lastSignIn ? fmtDateTime(u.lastSignIn) : 'Never'}</td>
                <td><Badge>{u.active ? 'active' : 'inactive'}</Badge></td>
                <td className="whitespace-nowrap text-right">
                  <Link to={`/control/activity?email=${encodeURIComponent(u.email)}`} className="mr-1 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"><Activity size={14} /> Activity</Link>
                  {edit && <Button size="sm" variant="ghost" icon={KeyRound} onClick={() => { setPwFor(u); setPw(tempPassword()) }}>Password</Button>}
                  {edit && !me && (
                    <Button size="sm" variant="ghost" icon={u.active ? UserX : UserCheck} disabled={!!busy}
                      onClick={() => { if (u.active && !confirm(`Turn off ${u.email}? They are signed out of the API at once and can't sign in until turned back on.`)) return
                        void run(u.id, () => updateLogin(u.id, { active: !u.active }), (l) => `${l.email} is now ${l.active ? 'on' : 'off'}.`) }}>
                      {u.active ? 'Turn off' : 'Turn on'}
                    </Button>
                  )}
                </td>
              </tr>
            )
          })}
          {users && !users.length && !error && <tr><td colSpan={6} className="!py-6 text-center text-slate-500">No logins yet. Use “Add login”.</td></tr>}
        </Table>
      </Card>
      <p className="mt-3 text-xs text-slate-500">
        Central Kitchen logins work across every outlet, and Admin is its main account. An outlet login works in its own outlet only. What each role can do, and what each outlet may open, is set in <Link className="text-[#18181b] underline" to="/control/roles">Roles &amp; Outlet Access</Link>.
        Passwords are never stored here; Supabase keeps them.
      </p>
    </>
  )
}
