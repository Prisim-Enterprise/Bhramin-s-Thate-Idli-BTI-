import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js'
import { IS_SHARE } from '../config'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

// Supabase is used for sign-in only. Without the keys (or in the shared demo page)
// it is null and the app falls back to the demo login.
// Where the sign-in is kept: Supabase's own default name, set here so the code below reads the same place.
const STORAGE_KEY = url ? `sb-${new URL(url).hostname.split('.')[0]}-auth-token` : ''

// Renewing the sign-in without internet can properly take about 30 seconds, so a lock is only called stuck after that.
const LOCK_STUCK_MS = 40_000

/**
 * Lets one tab at a time renew the sign-in, like Supabase's own lock. The difference: Chrome can freeze a page that
 * was left (for the Back button) while it holds the lock, and Supabase's lock then waits for that page. No tab could
 * renew the sign-in, so nothing would be sent to the server. After a while, this one takes the lock over.
 */
async function signInLock<R>(name: string, wait: number, work: () => Promise<R>): Promise<R> {
  if (!navigator.locks) return work()
  let started: Promise<R> | undefined
  const run = () => (started = work())
  const tooLong = () => Object.assign(new Error('The sign-in is being renewed in another tab.'), { isAcquireTimeout: true }) // the mark Supabase looks for
  if (wait === 0) {
    const got = await navigator.locks.request(name, { ifAvailable: true }, async (lock) => (lock ? { value: await run() } : null))
      .catch((e) => { if (!started) throw e; return started.then((value) => ({ value })) })
    if (!got) throw tooLong()
    return got.value
  }
  const giveUp = new AbortController()
  const timer = setTimeout(() => giveUp.abort(), wait > 0 ? wait : LOCK_STUCK_MS)
  try {
    return await navigator.locks.request(name, { signal: giveUp.signal }, () => { clearTimeout(timer); return run() })
  } catch (e) {
    // If another tab took the lock over after this work began, the work still finishes: use its result.
    if (started) return started
    if (!giveUp.signal.aborted) throw e
    if (wait > 0) throw tooLong()
  } finally {
    clearTimeout(timer)
  }
  try {
    return await navigator.locks.request(name, { steal: true }, run)
  } catch (e) {
    if (started) return started
    throw e
  }
}

export const supabase: SupabaseClient | null = !IS_SHARE && url && key ? createClient(url, key, { auth: { storageKey: STORAGE_KEY, lock: signInLock } }) : null

/** How long a sign-in can be used without reaching the internet after its last renewal. */
const OFFLINE_DAYS = 3

/**
 * The sign-in kept on this device, for when Supabase can't be reached to renew it. It only opens the screens and
 * this device's own data: the server still checks every request and won't accept an expired sign-in.
 */
export function offlineSession(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Session | null
    if (!s?.user?.id || !s.refresh_token || !s.expires_at) return null
    return Date.now() / 1000 < s.expires_at + OFFLINE_DAYS * 86_400 ? s : null
  } catch {
    return null
  }
}
export const forgetSession = () => { try { localStorage.removeItem(STORAGE_KEY) } catch { /* nothing kept */ } }
