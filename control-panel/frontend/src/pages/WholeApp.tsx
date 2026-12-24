import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ExternalLink } from 'lucide-react'
import { adminSidebar, type SideLink } from '@bti/components/AdminNav'
import { Badge, Card, PageHeader, Table, inputCls } from '@bti/components/ui'
import { Tile } from '@bti/components/report'
import { useApp } from '@bti/context/AppContext'
import { useReportData } from '@bti/data/analytics'
import { pageRecords } from './appPulse'
import { fmtDateTime } from '@bti/data/entries'
import { ROLES, type ModuleId } from '@bti/data/mock'
import { useSettlements } from '@bti/data/settlements'
import { useVoiceNotes } from '@bti/data/voiceNotes'

// The whole app on one page: every page of the dashboards, which roles can open it, what it holds, and a way in.
// Plus the settings that change how the app works, wherever they live.

const SETTINGS: { to: string; label: string; what: string }[] = [
  { to: '/admin/pos/setup', label: 'POS Setup', what: 'Menu, GST (included or added, rate), round off, receipt, which outlets bill on the POS or Petpooja' },
  { to: '/control/roles', label: 'Roles & Outlet Access', what: 'What each role can view, add, edit, approve or delete; which outlets a login sees' },
  { to: '/control/users', label: 'Users & Login', what: 'Add logins, set role and branch, turn off, reset password' },
  { to: '/control', label: 'Dashboards on / off', what: 'Turn the dashboards off for everyone (Control Overview, top card)' },
  { to: '/admin/accounting/tally', label: 'Company & ledgers', what: 'Company details, books from date, ledgers and groups (Gateway of Tally)' },
  { to: '/admin/accounting/aggregator', label: 'Partner terms & outlet IDs', what: 'Swiggy / Zomato commission terms and their outlet IDs' },
  { to: '/admin/accounting/pnl', label: 'MIS layout', what: 'Which heads show in the MIS: fixed (salary, bonus, rent, remuneration) and variable' },
  { to: '/control/ocr', label: 'Bill reading', what: 'Sarvam handwritten reads: 10 a day, shared by every login' },
  { to: '/control/integrations', label: 'Integrations & AI', what: 'POS, aggregators, AI models, network' },
]

const MODULE_NAME: Record<ModuleId, string> = {
  dashboard: 'Dashboard', sales: 'Sales', expenses: 'Expenses', ocr: 'Bill reading', accounts: 'Accounts', purchase: 'Purchase', indent: 'Indent',
  deductions: 'Deductions', salary: 'Salary', users: 'Users', settings: 'Settings',
}

export default function WholeApp() {
  const { permissions } = useApp()
  const R = useReportData()
  const voices = useVoiceNotes()
  const settlements = useSettlements()
  const [q, setQ] = useState('')
  const records = useMemo(() => pageRecords(R.d, voices, settlements), [R.d, voices, settlements])

  const sections = useMemo(() => {
    // Single links go under the sidebar heading above them ("Main pages" before the first); each group keeps its own card.
    let here: { section: string; links: SideLink[] } = { section: 'Main pages', links: [] }
    const out = [here]
    for (const e of adminSidebar()) {
      if (e.kind === 'heading') { here = { section: e.label, links: [] }; out.push(here) }
      else if (e.kind === 'link') here.links.push(e)
      else out.push({ section: e.label, links: e.items })
    }
    return out.filter((x) => x.links.length)
  }, [])
  const roleCan = (r: string, l: SideLink) => (l.anyOf ?? [l.module]).some((m) => permissions[r as keyof typeof permissions]?.[m]?.includes('view'))
  const match = (l: SideLink, s: string) => !q.trim() || `${l.label} ${s}`.toLowerCase().includes(q.trim().toLowerCase())
  const pages = sections.flatMap((s) => s.links)
  const withData = Object.values(records).filter((r) => r.n > 0).length
  const alerts = Object.entries(records).filter(([, r]) => r.alert)

  return (
    <>
      <PageHeader title="Whole app" subtitle="Every page of the PRISIM dashboards: who can open it, what it holds, and the settings that change how it works" />

      <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Tile label="Pages in the app" value={String(new Set(pages.map((p) => p.to)).size)} note={`${sections.length} sections`} />
        <Tile label="Pages holding data" value={String(withData)} note="of the pages that keep records" />
        <Tile label="Roles" value={String(ROLES.length)} note="set on Roles & Outlet Access" />
        <Tile label="Needs a look" value={String(alerts.length)} tone={alerts.length ? 'amber' : 'green'} note={alerts.map(([to, r]) => `${pages.find((p) => p.to === to)?.label ?? to}: ${r.alert}`).join(' · ') || 'nothing waiting'} />
      </div>

      <Card title="Settings that change how the app works" className="mb-4" pad={false}>
        <ul className="divide-y divide-slate-100 text-sm">
          {SETTINGS.map((s) => (
            <li key={s.to + s.label} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
              <span className="min-w-0 flex-1"><span className="block font-medium text-slate-900">{s.label}</span><span className="text-xs text-slate-500">{s.what}</span></span>
              <Link to={s.to} className="inline-flex items-center gap-1 text-xs font-medium text-[#18181b]">Open <ExternalLink size={12} /></Link>
            </li>
          ))}
        </ul>
      </Card>

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <input aria-label="Find a page" className={inputCls + ' !w-64'} placeholder="Find a page…" value={q} onChange={(e) => setQ(e.target.value)} />
        <p className="text-xs text-slate-500">Role names in each row can open that page. <Badge tone="slate">CK only</Badge> pages are never shown to outlet logins.</p>
      </div>

      {sections.map((s) => {
        const links = s.links.filter((l) => match(l, s.section))
        if (!links.length) return null
        return (
          <Card key={s.section} title={s.section} className="mb-4" pad={false}>
            <Table head={['Page', 'Who can open it', 'Records', 'Last change', '']}>
              {links.map((l) => {
                const r = records[l.to.split('?')[0]]
                const Icon = l.icon
                return (
                  <tr key={l.to} data-testid="app-page">
                    <td><span className="flex items-center gap-2 font-medium text-slate-900"><Icon size={15} className="text-[#18181b]" />{l.label}{l.central && <Badge tone="slate">CK only</Badge>}</span>
                      <span className="block max-w-[16rem] whitespace-normal text-xs text-slate-400">{(() => { const ms = [...new Set(l.anyOf ?? [l.module])]; return ms.length > 3 ? 'Any of its pages’ permissions' : ms.map((m) => MODULE_NAME[m]).join(' or ') + ' permission' })()}</span></td>
                    <td className="max-w-[22rem] whitespace-normal"><span className="flex flex-wrap gap-1">{ROLES.filter((ro) => roleCan(ro.id, l)).map((ro) => <Badge key={ro.id} tone="violet">{ro.name}</Badge>)}</span></td>
                    <td className="tabular-nums">{r ? <>{r.n} <span className="text-xs text-slate-500">{r.what}</span>{r.alert && <span className="block text-xs font-medium text-amber-700">{r.alert}</span>}</> : <span className="text-slate-400">—</span>}</td>
                    <td className="whitespace-nowrap text-slate-500">{r?.last ? fmtDateTime(r.last) : '—'}</td>
                    <td className="text-right"><Link to={l.to} className="inline-flex items-center gap-1 text-xs font-medium text-[#18181b]">Open <ExternalLink size={12} /></Link></td>
                  </tr>
                )
              })}
            </Table>
          </Card>
        )
      })}
    </>
  )
}
