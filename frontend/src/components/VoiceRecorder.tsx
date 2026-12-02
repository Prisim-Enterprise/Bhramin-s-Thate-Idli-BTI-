import { useEffect, useRef, useState } from 'react'
import { Loader2, Mic, Play, RotateCcw, Square, Trash2 } from 'lucide-react'
import { fileBlob } from '../lib/api'
import type { ReceiptFile } from '../data/ledgerStore'

// Record a short voice message in the browser (the phone's or computer's microphone), listen to it, keep or redo it.
// Up to 2 minutes; saved as a small audio file with the expense or the outlet's voice messages.

export const MAX_VOICE_SECONDS = 120

function pickType() {
  for (const t of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg']) if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(t)) return t
  return ''
}
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

export type Recording = { file: File; seconds: number }

export default function VoiceRecorder({ value, onChange, label = 'Voice message', optional = true }: { value: Recording | null; onChange: (r: Recording | null) => void; label?: string; optional?: boolean }) {
  const [state, setState] = useState<'idle' | 'recording'>('idle')
  const [secs, setSecs] = useState(0)
  const [err, setErr] = useState<string | null>(null)
  const rec = useRef<MediaRecorder | null>(null)
  const timer = useRef<number | null>(null)
  const url = useRef<string | null>(null)
  const [src, setSrc] = useState<string | null>(null)

  useEffect(() => {
    if (url.current) URL.revokeObjectURL(url.current)
    url.current = value ? URL.createObjectURL(value.file) : null
    setSrc(url.current)
  }, [value])
  useEffect(() => () => { rec.current?.stream.getTracks().forEach((t) => t.stop()); if (timer.current) clearInterval(timer.current); if (url.current) URL.revokeObjectURL(url.current) }, [])

  const start = async () => {
    setErr(null)
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return setErr('This browser cannot record. Use Chrome on the phone or computer.')
    let stream: MediaStream
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }) } catch { return setErr('Microphone not allowed. Allow the microphone for this site in the browser, then try again.') }
    const type = pickType()
    const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined)
    const chunks: Blob[] = []
    const began = Date.now()
    r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
    r.onstop = () => {
      stream.getTracks().forEach((t) => t.stop())
      if (timer.current) { clearInterval(timer.current); timer.current = null }
      setState('idle')
      const blob = new Blob(chunks, { type: r.mimeType || type || 'audio/webm' })
      if (!blob.size) return setErr('Nothing was recorded. Try again.')
      const ext = /mp4/.test(blob.type) ? 'm4a' : /ogg/.test(blob.type) ? 'ogg' : 'webm'
      const seconds = Math.max(1, Math.round((Date.now() - began) / 1000))
      onChange({ file: new File([blob], `voice-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.${ext}`, { type: blob.type }), seconds })
    }
    rec.current = r
    r.start()
    setSecs(0); setState('recording')
    timer.current = window.setInterval(() => {
      const s = Math.round((Date.now() - began) / 1000)
      setSecs(s)
      if (s >= MAX_VOICE_SECONDS && r.state === 'recording') r.stop()
    }, 250)
  }
  const stop = () => { if (rec.current?.state === 'recording') rec.current.stop() }

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3" data-testid="voice-recorder">
      <p className="mb-2 text-xs font-medium text-slate-600">{label} <span className="font-normal text-slate-400">({optional ? 'optional, ' : ''}up to 2 minutes)</span></p>
      {state === 'recording' ? (
        <div className="flex items-center gap-3">
          <span className="relative flex h-3 w-3"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-75" /><span className="relative inline-flex h-3 w-3 rounded-full bg-rose-600" /></span>
          <span className="font-semibold tabular-nums text-rose-700">Recording {mmss(secs)}</span>
          <button type="button" onClick={stop} className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-2 text-sm font-semibold text-white hover:bg-rose-700"><Square size={14} /> Stop</button>
        </div>
      ) : value && src ? (
        <div className="flex flex-wrap items-center gap-2">
          <audio controls src={src} className="h-9 min-w-0 flex-1" aria-label="Recorded voice message" />
          <span className="text-xs tabular-nums text-slate-500">{mmss(value.seconds)}</span>
          <button type="button" onClick={() => void start()} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"><RotateCcw size={13} /> Record again</button>
          <button type="button" onClick={() => onChange(null)} aria-label="Remove the voice message" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-rose-600"><Trash2 size={15} /></button>
        </div>
      ) : (
        <button type="button" onClick={() => void start()} className="inline-flex items-center gap-2 rounded-lg border-2 border-[#7a2228] px-3 py-2 text-sm font-semibold text-[#7a2228] hover:bg-[#fbf3e4]"><Mic size={16} /> Record voice message</button>
      )}
      {err && <p className="mt-2 text-xs text-rose-700">{err}</p>}
    </div>
  )
}

/** A saved voice message: a small Play button that opens the player when pressed (the file is fetched only then). */
export function VoiceClip({ file, seconds }: { file: ReceiptFile; seconds?: number }) {
  const [src, setSrc] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(false)
  useEffect(() => () => { if (src?.startsWith('blob:')) URL.revokeObjectURL(src) }, [src])
  if (src) return <audio controls autoPlay src={src} className="h-9 w-56 max-w-full" aria-label="Voice message" />
  if (!file.key && !file.dataUrl) return <span className="text-xs text-slate-400">audio not available</span>
  const load = () => {
    if (file.dataUrl) return setSrc(file.dataUrl)
    setBusy(true); setErr(false)
    fileBlob(file.key!).then((b) => setSrc(URL.createObjectURL(b))).catch(() => setErr(true)).finally(() => setBusy(false))
  }
  return (
    <button type="button" disabled={busy} onClick={load} aria-label="Play voice message"
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#7a2228]/10 px-3 py-1.5 text-xs font-semibold text-[#7a2228] hover:bg-[#7a2228]/20">
      {busy ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />} {err ? 'Could not load, try again' : `Play${seconds ? ' ' + mmss(seconds) : ''}`}
    </button>
  )
}
