import { Link } from 'react-router-dom'
import { Info } from 'lucide-react'

/** A Control Panel page that still shows sample figures: say so, and point to where the real records are kept. */
export default function SampleNotice({ links }: { links: { to: string; label: string }[] }) {
  return (
    <div data-testid="sample-notice" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <span className="inline-flex items-center gap-1.5 font-medium"><Info size={15} />Sample figures: changes here are not saved.</span>
      <span>The real records are on {links.map((l, i) => <span key={l.to}>{i > 0 && (i === links.length - 1 ? ' and ' : ', ')}<Link to={l.to} className="font-medium underline">{l.label}</Link></span>)}.</span>
    </div>
  )
}
