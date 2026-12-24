import { LogOut, PowerOff } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useSystem } from '../data/systemStore'
import { fmtDateTime } from '../data/entries'
import { controlUrl } from '../config'
import Logo from './Logo'

// The dashboards can be turned off for everyone except admins, from the Control Panel (a separate app).

/** Top-bar strip that reminds admins the dashboards are off for everyone else. */
export function DashboardsOffBanner() {
  const sys = useSystem(true)
  if (!sys?.off) return null
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-rose-600 px-4 py-1.5 text-center text-sm font-medium text-white">
      <PowerOff size={15} /> Dashboards are turned OFF for staff. Only admins can use the system.
      {controlUrl('/control') && <a href={controlUrl('/control')!} className="underline underline-offset-2">Turn on in the Control Panel</a>}
    </div>
  )
}

/** What staff see while the dashboards are off. */
export function DashboardsOffScreen({ message, at }: { message?: string; at?: string | null }) {
  const auth = useAuth()
  return (
    <div className="grid min-h-screen place-items-center bg-[#2f1f13] p-6 text-center text-white">
      <div className="max-w-md">
        <Logo size={80} className="mx-auto mb-6" />
        <PowerOff className="mx-auto text-[#cfae8a]" size={40} />
        <h1 className="mt-4 text-2xl font-semibold">The dashboard is turned off</h1>
        <p className="mt-2 text-white/80">An admin has turned off the dashboards{at ? ` on ${fmtDateTime(at)}` : ''}. Please try again later.</p>
        {message && <p className="mt-3 rounded-lg bg-white/10 px-4 py-2 text-[#efe2d1]">“{message}”</p>}
        <p className="mt-3 text-sm text-white/60">This page checks every 20 seconds and opens again by itself when it's turned back on.</p>
        <button onClick={() => void auth.signOut()} className="mt-6 inline-flex items-center gap-2 rounded-lg border border-white/30 px-4 py-2 text-sm hover:bg-white/10">
          <LogOut size={15} /> Sign out
        </button>
      </div>
    </div>
  )
}

/** The login's hotel can't use PRISIM right now: paused by PRISIM, or still being set up. */
export function HotelBlockedScreen({ message }: { message: string }) {
  const auth = useAuth()
  return (
    <div className="grid min-h-screen place-items-center bg-[#2f1f13] p-6 text-center text-white">
      <div className="max-w-md">
        <Logo size={80} className="mx-auto mb-6" />
        <PowerOff className="mx-auto text-[#cfae8a]" size={40} />
        <h1 className="mt-4 text-2xl font-semibold">PRISIM isn't available right now</h1>
        <p className="mt-2 text-white/80">{message}</p>
        <p className="mt-3 text-sm text-white/60">This page checks again every minute. Your records are safe.</p>
        <button onClick={() => void auth.signOut()} className="mt-6 inline-flex items-center gap-2 rounded-lg border border-white/30 px-4 py-2 text-sm hover:bg-white/10">
          <LogOut size={15} /> Sign out
        </button>
      </div>
    </div>
  )
}
