import { cloudStore } from './cloudStore'
import { fileToCloud, type ReceiptFile } from './ledgerStore'

// Voice messages from the outlets, kept outlet by outlet. Staff record them at the POS (mainly to say what money was
// spent and why); accounts listens on Petty Expenses, turns them into expenses, or marks them done.

export type VoiceNote = {
  id: string
  branch: string // the outlet it came from
  date: string // yyyy-mm-dd (India)
  at: string // when it was recorded (ISO)
  by: string // who recorded it
  audio: ReceiptFile
  seconds: number
  note?: string // anything typed with it
  amount?: number // an amount, if one was typed
  ledger?: string // what it was spent on, when the expense was entered with it at the outlet
  status: 'new' | 'done'
  voucherId?: string // the expense made from it
  doneBy?: string
  doneAt?: string
}

const store = cloudStore<VoiceNote>('prisim.voiceNotes', {
  kind: 'voiceNotes',
  idOf: (v) => v.id,
  prepare: async (v) => { const a = await fileToCloud(v.audio); return a === v.audio ? v : { ...v, audio: a! } },
})

export const useVoiceNotes = store.use
export const voiceNotesNow = () => store.get()

export function addVoiceNote(v: Omit<VoiceNote, 'id' | 'status'> & { status?: VoiceNote['status'] }): VoiceNote {
  const n: VoiceNote = { status: 'new', ...v, id: `voice-${v.branch}-${Date.now().toString(36) + Math.random().toString(36).slice(2, 6)}` }
  if (!store.set([n, ...store.get()])) throw new Error('Could not save the voice message. Check your connection and try again.')
  return n
}

export function markVoiceNote(id: string, by: string, voucherId?: string) {
  store.set(store.get().map((v) => (v.id === id ? { ...v, status: 'done', voucherId: voucherId ?? v.voucherId, doneBy: by, doneAt: new Date().toISOString() } : v)))
}

export function reopenVoiceNote(id: string) {
  store.set(store.get().map((v) => (v.id === id ? { ...v, status: 'new', doneBy: undefined, doneAt: undefined } : v)))
}

export function deleteVoiceNote(id: string) {
  store.set(store.get().filter((v) => v.id !== id))
}

/**
 * An outlet expense must come with a voice message. Save the expense with the recording, and send the same recording
 * to the Central Kitchen's Misk inbox, already marked as entered (so it is not entered twice).
 */
export async function saveOutletExpenseVoice(x: { branch: string; date: string; ledger: string; amount: number; note?: string; by: string; audio: ReceiptFile; seconds: number; voucherId: string }) {
  addVoiceNote({ branch: x.branch, date: x.date, at: new Date().toISOString(), by: x.by, audio: x.audio, seconds: x.seconds, note: x.note?.trim() || undefined,
    amount: x.amount, ledger: x.ledger.trim(), status: 'done', voucherId: x.voucherId, doneBy: x.by, doneAt: new Date().toISOString() })
}
