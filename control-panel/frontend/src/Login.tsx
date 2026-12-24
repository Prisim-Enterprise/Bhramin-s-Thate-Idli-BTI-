import { useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useApp } from '@bti/context/AppContext'
import { useAuth } from '@bti/context/AuthContext'
import { Field, inputCls } from '@bti/components/ui'
import Logo from '@bti/components/Logo'

// Sign-in for the Control Panel. Same logins as the PRISIM app (Supabase), but only the PRISIM team gets in
// (checked by the server once signed in: see App.tsx). Without Supabase keys (demo), it opens as the admin.
export default function Login() {
  const { setRole, setOutlet } = useApp()
  const auth = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(await auth.signIn(email.trim(), password))
    setBusy(false)
    setPassword('')
  }

  if (auth.enabled && auth.session && !auth.loading) return <Navigate to="/control" replace />

  return (
    <div className="grid min-h-screen place-items-center bg-gradient-to-br from-zinc-900 via-ink-900 to-black p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl sm:p-8">
        <div className="mb-6 flex flex-col items-center text-center">
          <Logo size={64} />
          <h1 className="mt-3 text-lg font-semibold text-slate-900">PRISIM Control Panel</h1>
          <p className="text-sm text-slate-500">Hotels, settings and access. For the PRISIM team.</p>
        </div>

        {auth.enabled && auth.loading ? (
          <p className="text-center text-sm text-slate-500">Checking sign-in…</p>
        ) : auth.enabled ? (
          <form onSubmit={submit} className="space-y-3">
            <Field label="Email"><input type="email" required autoComplete="email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
            <Field label="Password"><input type="password" required autoComplete="current-password" className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
            {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
            <button type="submit" disabled={busy} className="w-full rounded-xl bg-zinc-900 py-2.5 font-medium text-white hover:bg-black disabled:opacity-60">
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
            <p className="text-center text-xs text-slate-400">Use the same login as the PRISIM app.</p>
          </form>
        ) : (
          <div className="space-y-3">
            <button onClick={() => { setRole('admin'); setOutlet(null); navigate('/control') }}
              className="w-full rounded-xl bg-zinc-900 py-2.5 font-medium text-white hover:bg-black">Open as admin (demo)</button>
            <p className="text-center text-xs text-slate-400">Demo only — no real authentication.</p>
          </div>
        )}
      </div>
    </div>
  )
}
