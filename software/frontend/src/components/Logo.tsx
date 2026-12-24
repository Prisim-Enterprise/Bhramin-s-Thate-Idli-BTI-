// PRISIM logo: the round badge (white P on black) from www.prisim.co.in.
// The restaurant's own name and GST details are company data (Company Creation), not the app's brand.
export const BRAND_NAME = 'PRISIM'
import logo from '../assets/prisim-logo.png'

export const BRAND_LOGO = logo

export default function Logo({ size = 40, className = '' }: { size?: number; className?: string }) {
  return (
    <span className={`inline-block shrink-0 overflow-hidden rounded-full bg-black ring-2 ring-white/20 ${className}`} style={{ width: size, height: size }}>
      <img src={BRAND_LOGO} alt={`${BRAND_NAME} logo`} className="h-full w-full object-cover" />
    </span>
  )
}
