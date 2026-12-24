import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js'
import { forgetSession, offlineSession, supabase } from '../lib/supabase'
import { switchOwner, syncAll } from '../data/cloudStore'
import { outletOf } from '../data/access'
import { DEFAULT_PERMISSIONS, ROLES, type PermissionMatrix, type RoleId } from '../data/mock'
import { API_ON, getMe, getPermissions, getPickedHotel } from '../lib/api'
import { useApp } from './AppContext'

type Auth = {
  enabled: boolean // false = demo login (no Supabase keys)
  loading: boolean
  session: Session | null
  email: string | null
  signIn: (email: string, password: string) => Promise<string | null> // returns an error message, or null
  signOut: () => Promise<boolean> // false = the person chose to stay signed in
}

const AuthContext = createContext<Auth | null>(null)

// The role lives in the user's app_metadata, which only an admin can change in Supabase.
// Users without a role get Auditor (view only).
/** How often an open screen checks whether its login's role or place was changed in the Control Panel. */
const ROLE_CHECK_MS = 60_000
const roleFrom = (r: unknown): RoleId => (ROLES.some((x) => x.id === r) ? (r as RoleId) : 'auditor')

/** A saved matrix with any newer modules filled in from the defaults. */
export function fillPermissions(m: Partial<Record<RoleId, Partial<PermissionMatrix[RoleId]>>>): PermissionMatrix {
  return Object.fromEntries(ROLES.map((r) => [r.id, { ...DEFAULT_PERMISSIONS[r.id], ...(m[r.id] ?? {}) }])) as PermissionMatrix
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { setRole, setOutlet, setPermissions, setOutletAccess } = useApp()
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(!!supabase)
  const [me, setMe] = useState<{ id: string; role: string; branch: string } | null>(null)
  const [applied, setApplied] = useState('')

  useEffect(() => {
    if (!supabase) return
    // Without internet Supabase can't renew an expired sign-in (and spends up to 30 seconds trying), so a POS counter
    // reopened offline would be locked out. Use the sign-in kept on this device until Supabase can be reached.
    let answered = false
    const useOffline = () => {
      const kept = answered ? null : offlineSession()
      if (kept) { setSession(kept); setLoading(false) }
    }
    const timer = setTimeout(useOffline, navigator.onLine ? 3000 : 0)
    supabase.auth.getSession().then(({ data, error }) => {
      answered = true
      setSession(data.session ?? (isAuthRetryableFetchError(error) ? offlineSession() : null))
      setLoading(false)
    }).catch(() => { answered = true; setSession(offlineSession()); setLoading(false) })
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'INITIAL_SESSION') return // getSession above answers this, and knows whether it was only the internet
      answered = true
      setSession(s)
    })
    return () => { clearTimeout(timer); data.subscription.unsubscribe() }
  }, [])

  // Who this is: the server's answer once it arrives, until then what the sign-in token says.
  const userId = session?.user.id ?? ''
  const place = me && me.id === userId ? me : session?.user.app_metadata
  const role = roleFrom(place?.role)
  const outlet = outletOf(place?.branch as string | undefined)
  // In the Control Panel the PRISIM team works in one hotel at a time: each hotel gets its own copy in this browser,
  // so records never carry over from one hotel to another (nor do changes not sent yet).
  const hotel = getPickedHotel()
  const owner = hotel ? `${userId}@${hotel}` : userId
  const identity = userId ? `${userId}|${role}|${outlet ?? 'CK'}${hotel ? '|' + hotel : ''}` : ''

  // Nothing is drawn for a login until its role, outlet and own copy of the data are in place,
  // so the last person's screens and records never show.
  useEffect(() => {
    if (!supabase || !identity) return
    setRole(role)
    setOutlet(outlet)
    switchOwner(owner, identity)
    setApplied(identity)
  }, [identity]) // eslint-disable-line react-hooks/exhaustive-deps

  // Load the shared data from the cloud once signed in, and again when the tab is opened.
  const ready = !!identity && applied === identity
  useEffect(() => {
    if (!ready) return
    // Role permissions are set by an admin in the Control Panel and kept on the server, so every login gets the same rules.
    const loadPermissions = () => {
      if (!API_ON) return
      getPermissions<PermissionMatrix>()
        .then((r) => { setPermissions(fillPermissions(r.matrix)); setOutletAccess(r.outlets ?? {}) })
        .catch(() => { /* keep the last known rules */ })
      getMe().then((m) => setMe((old) => (old && old.id === m.id && old.role === m.role && old.branch === m.branch ? old : m)))
        .catch(() => { /* keep what the sign-in token says */ })
    }
    void syncAll()
    loadPermissions()
    const onFocus = () => { if (document.visibilityState === 'visible') { void syncAll(); loadPermissions() } }
    document.addEventListener('visibilitychange', onFocus)
    // A role or place changed in the Control Panel reaches an open screen within about a minute, without signing out:
    // ask the server who this is, and when it differs, renew the sign-in so the token carries the new role too.
    const watch = setInterval(() => {
      if (!API_ON || document.visibilityState !== 'visible') return
      getMe().then((m) => {
        if (m.id !== userId || (roleFrom(m.role) === role && (outletOf(m.branch) ?? null) === (outlet ?? null))) return
        setMe(m)
        void supabase?.auth.refreshSession().catch(() => { /* the server's answer is used meanwhile */ })
      }).catch(() => { /* offline: keep what we have */ })
    }, ROLE_CHECK_MS)
    return () => { document.removeEventListener('visibilitychange', onFocus); clearInterval(watch) }
  }, [ready, identity, setPermissions, setOutletAccess]) // eslint-disable-line react-hooks/exhaustive-deps

  const signIn = async (email: string, password: string) => {
    if (!supabase) return null
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    return error ? error.message : null
  }

  const signOut = async () => {
    if (!supabase) return true
    if (!navigator.onLine && !window.confirm('There’s no internet. If you sign out, nobody can sign in or bill on this device until it’s back. Sign out anyway?')) return false
    // Supabase can't sign out without internet, so also remove the sign-in from this device.
    const { error } = navigator.onLine ? await supabase.auth.signOut() : { error: true }
    if (error) { forgetSession(); setSession(null) }
    return true
  }

  return (
    <AuthContext.Provider value={{ enabled: !!supabase, loading: loading || (!!identity && !ready), session, email: session?.user.email ?? null, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
