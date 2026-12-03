import { useState, type ReactNode } from 'react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { ArrowLeftRight, LogOut, Menu, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import AccountMenu from '@bti/components/AccountMenu'
import SyncBadge from '@bti/components/SyncBadge'
import { canSee } from '@bti/components/Layout'
import { useApp } from '@bti/context/AppContext'
import { useAuth } from '@bti/context/AuthContext'
import { IS_DEMO } from '@bti/config'
import { CONTROL_GROUPS } from './pages/controlNav'
import { APP_URL } from './config'

// The Control Panel's frame: its own purple sidebar (Setup / Money / Access & System) and top bar,
// so it is never mistaken for the BTI app. The way back to the app is a link to the app's own address.
const NAME = 'Prisim Control Panel'
const BACK = { label: 'Centre Kitchen Dashboard', href: APP_URL + '/admin' }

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
      <aside className={`fixed inset-y-0 left-0 z-40 flex w-64 transform flex-col overflow-y-auto bg-[#1e1338] px-3 py-4 transition-all duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${slim ? 'lg:w-[76px] lg:px-2' : ''} ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <button onClick={() => setSlim(!slim)} aria-label={slim ? 'Show the side panel' : 'Hide the side panel'} title={slim ? 'Show the side panel' : 'Hide the side panel'}
          className={`mb-2 hidden h-9 w-9 shrink-0 place-items-center rounded-lg text-slate-300 ring-1 ring-white/15 hover:bg-white/10 hover:text-white lg:grid ${slim ? 'mx-auto' : 'ml-auto'}`}>
          {slim ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
        </button>
        {slim && (
          <Link to="/control" className="mb-5 hidden justify-center border-b border-white/10 pb-4 lg:flex" title={NAME}>
            <div className="grid h-9 w-9 place-items-center rounded-lg bg-violet-500 font-bold text-white">P</div>
          </Link>
        )}
        <div className={`mb-6 flex items-center justify-between px-2 ${hide}`}>
          <Link to="/control" className="flex items-center gap-2">
            <div className="grid h-8 w-8 place-items-center rounded-lg bg-violet-500 font-bold text-white">P</div>
            <div>
              <p className="text-sm font-semibold text-white">{NAME}</p>
              <p className="text-[11px] text-slate-400">Settings, money & access</p>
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
                      className={({ isActive }) => `flex items-center gap-2.5 rounded-lg px-3 py-1.5 text-sm transition ${slim ? 'lg:justify-center lg:px-0 lg:py-2' : ''} ${isActive ? 'bg-violet-500/20 font-semibold text-white' : 'font-medium text-slate-300 hover:bg-white/5 hover:text-white'}`}>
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
          <span className="hidden rounded-md bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-700 sm:inline">{NAME}</span>
          <span className="hidden text-sm text-slate-500 md:inline">
            {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </span>
          {IS_DEMO && <span className="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Demo · sample data</span>}
          <div className="ml-auto flex items-center gap-3">
            <SyncBadge />
            <AccountMenu switchTo={BACK} />
          </div>
        </header>
        <main className="flex-1 p-4 lg:p-6">{children}</main>
      </div>
    </div>
  )
}
