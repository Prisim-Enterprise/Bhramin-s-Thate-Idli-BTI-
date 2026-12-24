import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { getPickedHotel, setPickedHotel } from '@bti/lib/api'
import { getControlMe, listHotels, type ControlMe, type Hotel } from './lib/controlApi'

// The Control Panel is run by the PRISIM team, one hotel at a time. The hotel picked at the top is remembered in
// this browser and sent with every request (X-Hotel); the servers honour it for PRISIM staff only.
// Picking another hotel reloads the Control Panel, so nothing from the last hotel stays on screen or in memory.

const PICK_KEY = 'prisim.cp.hotel'

/** Call once before the Control Panel draws (main.tsx). */
export function loadPickedHotel() {
  try { setPickedHotel(localStorage.getItem(PICK_KEY) ?? '') } catch { /* no storage: the login's own hotel */ }
}

/** Work in another hotel ('' = the signed-in login's own). */
export function pickHotel(id: string, to = '/control') {
  try { if (id) localStorage.setItem(PICK_KEY, id); else localStorage.removeItem(PICK_KEY) } catch { /* ignore */ }
  window.location.assign(to)
}

type Ctx = {
  me: ControlMe | null // null while loading, or when refused (see error)
  error: string | null // the server's answer when this login may not use the Control Panel
  hotels: Hotel[] | null
  reloadHotels: () => Promise<void>
  picked: string
}
const HotelContext = createContext<Ctx | null>(null)

export function HotelProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<ControlMe | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [hotels, setHotels] = useState<Hotel[] | null>(null)

  const reloadHotels = useCallback(async () => {
    try { setHotels(await listHotels()) } catch { setHotels((h) => h ?? []) }
  }, [])

  useEffect(() => {
    getControlMe()
      .then((m) => { setMe(m); void reloadHotels() })
      .catch((e: Error) => setError(e.message || 'The Control Panel could not be opened.'))
  }, [reloadHotels])

  return <HotelContext.Provider value={{ me, error, hotels, reloadHotels, picked: getPickedHotel() }}>{children}</HotelContext.Provider>
}

export function useHotels(): Ctx {
  const c = useContext(HotelContext)
  if (!c) throw new Error('useHotels outside HotelProvider')
  return c
}
