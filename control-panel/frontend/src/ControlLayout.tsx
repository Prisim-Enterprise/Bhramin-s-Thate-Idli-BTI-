import { useState, type ReactNode } from 'react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { AlertTriangle, ArrowLeftRight, Building, LogOut, Menu, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import AccountMenu from '@bti/components/AccountMenu'
import SyncBadge from '@bti/components/SyncBadge'
import { canSee } from '@bti/components/Layout'
import { useApp } from '@bti/context/AppContext'
import { useAuth } from '@bti/context/AuthContext'
import { IS_DEMO } from '@bti/config'
import { CONTROL_GROUPS } from './pages/controlNav'
import { pickHotel, useHotels } from './hotelContext'
import { APP_URL } from './config'
import Logo from '@bti/components/Logo'

// The Control Panel's frame: its own dark sidebar (PRISIM / Setup / Money / Access & System) and a top bar with the
// hotel being worked on, so it is never mistaken for the PRISIM app. The way back to the app is a link to its address.
const NAME = 'PRISIM Control Panel'
const BACK = { label: 'PRISIM app', href: APP_URL + '/admin' }

export default function ControlLayout({ children }: { children: ReactNode }) {
  const { can } = useApp()
  const auth = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  // Desktop only: tuck the sidebar away to a slim strip of icons. Remembered per browser.
  const [slim, setSlimState] = useState(() => { try { return localStorage.getItem('prisim.controlSlim') === '1' } catch { return false } })
  const setSlim = (v: boolean) => { setSlimState(v); try { localStorage.setItem('prisim.controlSlim', v ? '1' : '0') } catch { /* ignore */ } }
  const close = () => setOpen(false)
  const hide = slim ? 'lg:hidden' : ''

  return (
    <div className="flex min-h-screen">
      <aside className={`fixed inset-y-0 left-0 z-40 flex w-64 transform flex-col overflow-y-auto bg-[#0a0a0a] px-3 py-4 transition-all duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${slim ? 'lg:w-[76px] lg:px-2' : ''} ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <button onClick={() => setSlim(!slim)} aria-label={slim ? 'Show the side panel' : 'Hide the side panel'} title={slim ? 'Show the side panel' : 'Hide the side panel'}
          className={`mb-2 hidden h-9 w-9 shrink-0 place-items-center rounded-lg text-slate-300 ring-1 ring-white/15 hover:bg-white/10 hover:text-white lg:grid ${slim ? 'mx-auto' : 'ml-auto'}`}>
          {slim ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
        </button>
        {slim && (
          <Link to="/control" className="mb-5 hidden justify-center border-b border-white/10 pb-4 lg:flex" title={NAME}>
            <Logo size={36} />
          </Link>
        )}
        <div className={`mb-6 flex items-center justify-between px-2 ${hide}`}>
          <Link to="/control" className="flex items-center gap-2">
            <Logo size={32} />
            <div>
              <p className="text-sm font-semibold text-white">{NAME}</p>
              <p className="text-[11px] text-slate-400">Hotels, settings & access</p>
            </div>
          </Link>
          <button className="text-slate-400 lg:hidden" onClick={close} aria-label="Close menu"><X size={18} /></button>
        </div>

        <nav className="flex-1">
          {CONTROL_GROUPS.map((g) => {
            const items = g.items.filter((i) => canSee(i, can))
            if (!items.length) return null
            return (
              <div key={g.section} className="mb-4">
                <p className={`px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400 ${hide}`}>{g.section}</p>
                <div className="space-y-0.5">
                  {items.map((i) => (
                    <NavLink key={i.to} to={i.to} end={i.to === '/control'} onClick={close} title={i.label}
                      className={({ isActive }) => `flex items-center gap-2.5 rounded-lg px-3 py-1.5 text-sm transition ${slim ? 'lg:justify-center lg:px-0 lg:py-2' : ''} ${isActive ? 'bg-white/15 font-semibold text-white' : 'font-medium text-slate-300 hover:bg-white/5 hover:text-white'}`}>
                      <i.icon size={slim ? 19 : 17} strokeWidth={2.25} className="shrink-0" /><span className={hide}>{i.label}</span>
                    </NavLink>
                  ))}
                </div>
              </div>
            )
          })}
        </nav>

        <div className="mt-4 space-y-1 border-t border-white/10 pt-3">
          <a href={BACK.href} title={BACK.label}
            className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-1.5 text-sm font-medium text-slate-300 hover:bg-white/5 hover:text-white ${slim ? 'lg:justify-center lg:px-0' : ''}`}>
            <ArrowLeftRight size={16} className="shrink-0" /> <span className={hide}>{BACK.label}</span>
          </a>
          <button onClick={async () => { if (await auth.signOut()) navigate('/') }} title="Sign out"
            className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-1.5 text-sm font-medium text-slate-300 hover:bg-white/5 hover:text-white ${slim ? 'lg:justify-center lg:px-0' : ''}`}>
            <LogOut size={16} className="shrink-0" /> <span className={hide}>Sign out</span>
          </button>
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={close} />}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-2.5 backdrop-blur lg:px-6">
          <button className="text-slate-600 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={20} /></button>
          <span className="hidden rounded-md bg-zinc-100 px-2 py-0.5 text-xs font-semibold text-zinc-900 sm:inline">{NAME}</span>
          <span className="hidden text-sm text-slate-500 md:inline">
            {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </span>
          {IS_DEMO && <span className="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Demo · sample data</span>}
          <HotelPicker />
          <div className="ml-auto flex items-center gap-3">
            <SyncBadge />
            <AccountMenu switchTo={BACK} />
          </div>
        </header>
        <main className="flex-1 p-4 lg:p-6"><CantOpen />{children}</main>
      </div>
    </div>
  )
}

/** Which hotel the pages below are about. Changing it reloads the Control Panel in that hotel. */
function HotelPicker() {
  const { me, hotels, picked } = useHotels()
  const current = me?.hotel ?? picked
  // Hotels still in setup have no database to open yet: they are reached from the Hotels page.
  const open = (hotels ?? []).filter((h) => h.status !== 'setup' || h.id === current)
  if (!open.length) return null
  return (
    <label className="flex items-center gap-1.5 text-sm text-slate-600">
      <Building size={15} className="text-slate-400" />
      <span className="hidden sm:inline">Working in</span>
      <select aria-label="Hotel being worked on" value={current ?? ''} onChange={(e) => pickHotel(e.target.value)}
        className="max-w-[14rem] rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm font-semibold text-slate-900 focus:border-zinc-900 focus:outline-none">
        {!current && <option value="">Pick a hotel</option>}
        {open.map((h) => <option key={h.id} value={h.id}>{h.name}{h.status === 'suspended' ? ' (suspended)' : ''}</option>)}
      </select>
    </label>
  )
}

/** The hotel picked can't be opened (still in setup, or gone): say so, and offer the way back. */
function CantOpen() {
  const { me } = useHotels()
  if (me?.hotel && me.hotelStatus === 'suspended') {
    return (
      <div className="mb-4 flex items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
        <AlertTriangle size={16} className="shrink-0" />
        <span>{me.hotelName} is suspended: its people can't sign in to PRISIM. You can still look after it here.</span>
      </div>
    )
  }
  if (!me || me.hotel) return null
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <AlertTriangle size={16} className="shrink-0" />
      <span className="flex-1">{me.hotelError || "The hotel picked can't be opened."} Only the Hotels page works until another hotel is picked.</span>
      <button onClick={() => pickHotel('')} className="rounded-lg bg-white px-3 py-1 font-medium ring-1 ring-amber-300 hover:bg-amber-100">Go back to my own hotel</button>
    </div>
  )
}
