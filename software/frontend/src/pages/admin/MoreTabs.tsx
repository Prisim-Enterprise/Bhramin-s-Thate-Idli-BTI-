import { Link } from 'react-router-dom'
import { controlUrl } from '../../config'
import { Gift, Megaphone, MessageCircle, Phone, Search, Star, Users, UtensilsCrossed, type LucideIcon } from 'lucide-react'
import { Badge } from '../../components/ui'
import { useApp } from '../../context/AppContext'
import { BRANCHES, inr } from '../../data/mock'
import { useOutletInfo } from '../../data/controlData'
import { menuFor } from '../../data/posRules'
import { usePos } from '../../data/posStore'
import { NeedsConnection, OpsHeader } from './ops/shared'
import { useSalesEntries } from '../../data/posDays'

function Empty({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text: string }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center shadow-sm">
      <span className="grid h-12 w-12 place-items-center rounded-full bg-[#fbf3e4] text-[#7a2228]"><Icon size={22} /></span>
      <p className="mt-3 font-semibold text-slate-900">{title}</p>
      <p className="max-w-lg text-sm text-slate-500">{text}</p>
    </div>
  )
}

/** Menu: what the POS sells. Changed in POS Setup. */
export function MenuPage() {
  const { can, outlet } = useApp()
  const { config } = usePos()
  const items = !config ? [] : outlet ? menuFor(config, outlet) : config.menu.filter((i) => i.active)
  return (
    <div className="mx-auto max-w-7xl">
      <OpsHeader title="Menu">
        {!outlet && can('settings', 'edit') && <Link to="/admin/pos/setup" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50">Edit in POS Setup</Link>}
      </OpsHeader>
      {items.length ? (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500"><tr><th className="px-5 py-2.5 font-medium">Dish</th><th className="font-medium">Category</th><th className="px-5 text-right font-medium">Price</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((i) => <tr key={i.id}><td className="px-5 py-3 font-medium">{i.name}</td><td>{i.category}</td><td className="px-5 text-right">{inr(i.price / 100)}</td></tr>)}
            </tbody>
          </table>
        </div>
      ) : <Empty icon={UtensilsCrossed} title="No menu items yet" text="Dishes and prices appear here once the Central Kitchen admin adds them in POS Setup." />}
    </div>
  )
}

/** Marketing: offers and messages to customers. Needs WhatsApp/SMS and customer data from the POS. */
export function MarketingPage() {
  const ideas: [LucideIcon, string, string][] = [
    [MessageCircle, 'WhatsApp campaigns', 'Send offers to customers who ordered in the last 30 days.'],
    [Gift, 'Birthday and anniversary offers', 'Automatic greetings with a coupon on the day.'],
    [Star, 'Ask for reviews', 'A thank-you message with a review link after each order.'],
    [Users, 'Win back regulars', "Reach customers who haven't ordered in a while."],
  ]
  return (
    <div className="mx-auto max-w-7xl">
      <OpsHeader title="Marketing Automation" after={<Badge tone="violet">New</Badge>} />
      <NeedsConnection what="Campaigns need customer phone numbers from the POS and a WhatsApp or SMS account. Nothing is sent until both are connected." />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {ideas.map(([Icon, t, d]) => (
          <div key={t} className="flex gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#fbf3e4] text-[#7a2228]"><Icon size={20} /></span>
            <span><span className="block font-semibold text-slate-900">{t}</span><span className="text-sm text-slate-500">{d}</span><span className="mt-2 block"><Badge tone="slate">not set up</Badge></span></span>
          </div>
        ))}
      </div>
    </div>
  )
}

/** Management: every outlet with its details and how it is reporting. */
export function ManagementPage() {
  const { role } = useApp()
  const entries = useSalesEntries().entries
  const outletInfo = useOutletInfo()
  return (
    <div className="mx-auto max-w-7xl">
      <OpsHeader title="Management · Outlets">
        {role === 'admin' && controlUrl('/control/branches') && <a href={controlUrl('/control/branches')!} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50">Edit outlets</a>}
      </OpsHeader>
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500"><tr><th className="px-5 py-2.5 font-medium">Outlet</th><th className="font-medium">Manager</th><th className="font-medium">Phone</th><th className="font-medium">Hours</th><th className="font-medium">Last Imprest Book</th><th className="px-5 font-medium">POS</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {BRANCHES.map((b) => {
              const info = outletInfo[b.id]
              const last = entries.filter((e) => e.branch === b.id).map((e) => e.date).sort().pop()
              return (
                <tr key={b.id}>
                  <td className="px-5 py-3"><span className="font-medium text-slate-900">{b.name}</span><span className="block text-xs text-slate-500">{info?.address || b.city}</span></td>
                  <td>{info?.manager || b.manager || '—'}</td>
                  <td>{info?.phone ? <span className="inline-flex items-center gap-1"><Phone size={13} />{info.phone}</span> : '—'}</td>
                  <td>{info?.hours || '—'}</td>
                  <td>{last ? new Date(last + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : <span className="text-slate-400">none yet</span>}</td>
                  <td className="px-5"><Badge tone={b.status === 'online' ? 'green' : 'slate'}>{b.status === 'online' ? 'online' : 'not connected'}</Badge></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** CRM: customers, their orders and feedback. Comes from POS bills once connected. */
export function CrmPage() {
  return (
    <div className="mx-auto max-w-7xl">
      <OpsHeader title="CRM · Customers">
        <label className="relative"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input disabled aria-label="Search customers" placeholder="Search by name or phone" className="rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm" /></label>
      </OpsHeader>
      <NeedsConnection what="Customer names, phone numbers, visits and feedback come from POS bills and the ordering apps once connected." />
      <Empty icon={Megaphone} title="No customers yet" text="Once the POS is connected you'll see each customer's visits, total spend, favourite dishes and feedback here." />
    </div>
  )
}
