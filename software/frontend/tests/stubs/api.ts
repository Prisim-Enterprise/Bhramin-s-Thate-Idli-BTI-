// Stands in for lib/api in switch.test.ts: a cloud that can fail or answer late.
export const api = { remote: [] as unknown[], sent: [] as string[], fail: false, hold: null as Promise<void> | null }

export const API_ON = true
export async function apiList() {
  const answer = api.remote // what this login was allowed to see when it asked
  if (api.hold) await api.hold
  return answer
}
export async function apiPut(_kind: string, id: string, doc: unknown) {
  if (api.fail) throw new Error('offline')
  api.sent.push(id)
  api.remote = [...api.remote.filter((x) => (x as { id: string }).id !== id), doc]
}
export async function apiDelete() {
  if (api.fail) throw new Error('offline')
}
