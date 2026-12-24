import { audit, type Env } from './core'
import { hotelEnv, listHotels } from './hotels'

// Daily backup, run by the cron in wrangler.toml (02:00 India time), for every hotel on PRISIM, into the BACKUPS bucket:
// 1. Each hotel's whole database, as an SQL file: hotels/<hotel>/db/YYYY-MM-DD.sql.
//    Each table's section empties the table and inserts every row, so running the file puts the data back exactly as it was.
// 2. Each hotel's bill files: any file not backed up yet is copied to hotels/<hotel>/files/<same key>. The app never deletes files.
// 3. PRISIM's list of hotels (the PLATFORM database): platform/YYYY-MM-DD.sql.
// Copies made before PRISIM served several hotels (BTI only) are under db/ and files/ and are kept the same way.
// BACKUPS is its own bucket on purpose: the app's /api/files/:key serves only the hotel's FILES, so no login can download a backup.
// One hotel failing does not stop the others; its failure is written to that hotel's activity log.
//
// Restore (see README): apply the migrations to an empty database, then
//   npx wrangler r2 object get bti-backups/hotels/<hotel>/db/YYYY-MM-DD.sql --remote --file restore.sql
//   npx wrangler d1 execute <database> --remote --file restore.sql

const KEEP_DAILY_DAYS = 35 // daily copies older than this are removed, except the one made on the 1st of each month
const MAX_FILES_PER_RUN = 300 // keeps one run short; anything left over is copied the next night
const SKIP_TABLES = new Set(['sqlite_sequence', 'd1_migrations'])

const sqlValue = (v: unknown): string => {
  if (v === null || v === undefined) return 'NULL'
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL'
  if (typeof v === 'bigint') return v.toString()
  if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) {
    const bytes = v instanceof ArrayBuffer ? new Uint8Array(v) : new Uint8Array(v.buffer, v.byteOffset, v.byteLength)
    return `X'${[...bytes].map(b => b.toString(16).padStart(2, '0')).join('')}'`
  }
  if (Array.isArray(v)) return sqlValue(new Uint8Array(v)) // D1 returns BLOBs as arrays of bytes
  return `'${String(v).replace(/'/g, "''")}'`
}
const ident = (name: string) => `"${name.replace(/"/g, '""')}"`

export async function dumpDatabase(db: D1Database): Promise<{ sql: string; rows: Record<string, number> }> {
  const tables = (await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all<{ name: string }>()).results
    .map(t => t.name).filter(n => !SKIP_TABLES.has(n) && !n.startsWith('sqlite_') && !n.startsWith('_cf_')) // _cf_ tables are Cloudflare's own and cannot be read
  const out: string[] = [`-- BTI database backup, made ${new Date().toISOString()}`, '-- Run against a database that already has the tables (apply migrations first).', '']
  const rows: Record<string, number> = {}
  for (const t of tables) {
    const res = await db.prepare(`SELECT * FROM ${ident(t)}`).all<Record<string, unknown>>()
    rows[t] = res.results.length
    out.push(`-- ${t}: ${res.results.length} rows`, `DELETE FROM ${ident(t)};`)
    for (const r of res.results) {
      const cols = Object.keys(r)
      out.push(`INSERT INTO ${ident(t)} (${cols.map(ident).join(', ')}) VALUES (${cols.map(c => sqlValue(r[c])).join(', ')});`)
    }
    out.push('')
  }
  return { sql: out.join('\n'), rows }
}

async function listKeys(bucket: R2Bucket, prefix: string): Promise<Set<string>> {
  const keys = new Set<string>()
  let cursor: string | undefined
  do {
    const page = await bucket.list({ prefix, cursor, limit: 1000 })
    for (const o of page.objects) keys.add(o.key)
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  return keys
}

async function copyNewFiles(files: R2Bucket, backups: R2Bucket, prefix: string): Promise<{ copied: number; left: number }> {
  const [source, backedUp] = await Promise.all([listKeys(files, ''), listKeys(backups, prefix)])
  const todo = [...source].filter(k => !backedUp.has(prefix + k))
  let copied = 0
  for (const key of todo.slice(0, MAX_FILES_PER_RUN)) {
    const obj = await files.get(key)
    if (!obj) continue
    // Whole file in memory (bills are 20 MB at most): R2 will not take a stream whose length it cannot see.
    await backups.put(prefix + key, await obj.arrayBuffer(), { httpMetadata: obj.httpMetadata, customMetadata: obj.customMetadata })
    copied++
  }
  return { copied, left: todo.length - copied }
}

async function pruneOldDumps(backups: R2Bucket, today: string): Promise<number> {
  const cutoff = new Date(Date.parse(today) - KEEP_DAILY_DAYS * 86_400_000).toISOString().slice(0, 10)
  const keys = [...(await listKeys(backups, 'db/')), ...(await listKeys(backups, 'platform/')), ...(await listKeys(backups, 'hotels/'))]
  const old = keys.filter(k => {
    const m = k.match(/^(?:db|platform|hotels\/[a-z0-9]+\/db)\/(\d{4}-\d{2}-\d{2})\.sql$/) // dated database copies only, never files
    return !!m && m[1] < cutoff && !m[1].endsWith('-01')
  })
  for (let i = 0; i < old.length; i += 1000) await backups.delete(old.slice(i, i + 1000))
  return old.length
}

const sqlMeta = (rows: Record<string, number>) => ({ httpMetadata: { contentType: 'application/sql' }, customMetadata: { rows: JSON.stringify(rows) } })
const total = (rows: Record<string, number>) => Object.values(rows).reduce((a, b) => a + b, 0)

export async function runBackup(env: Env): Promise<string> {
  const backups = env.BACKUPS
  if (!backups) throw new Error('No BACKUPS bucket bound to this Worker (see wrangler.toml).')
  if (!env.PLATFORM) throw new Error('No PLATFORM database bound to this Worker (see wrangler.toml).')
  const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10) // India date

  const platform = await dumpDatabase(env.PLATFORM)
  await backups.put(`platform/${today}.sql`, platform.sql, sqlMeta(platform.rows))

  const notes: string[] = [], failed: string[] = []
  for (const hotel of await listHotels(env)) {
    if (hotel.status === 'setup') continue // nothing stored yet; suspended hotels are still backed up
    const h = hotelEnv(env, hotel)
    if (!h) { failed.push(hotel.id); notes.push(`${hotel.id}: its database or bucket is not bound to this Worker`); continue }
    try {
      const { sql, rows } = await dumpDatabase(h.DB)
      const dbKey = `hotels/${hotel.id}/db/${today}.sql`
      await backups.put(dbKey, sql, sqlMeta(rows))
      const files = await copyNewFiles(h.FILES, backups, `hotels/${hotel.id}/files/`)
      const note = `${dbKey}: ${total(rows)} rows, ${Math.round(sql.length / 1024)} KB; files copied ${files.copied}${files.left ? `, ${files.left} left for next run` : ''}`
      await audit(h, 'system', 'backup', 'backup', note)
      notes.push(note)
    } catch (e) {
      failed.push(hotel.id)
      notes.push(`${hotel.id}: ${String(e).slice(0, 300)}`)
      await audit(h, 'system', 'backup-failed', 'backup', String(e).slice(0, 500)).catch(() => {})
    }
  }
  const pruned = await pruneOldDumps(backups, today)
  const summary = `platform/${today}.sql (${total(platform.rows)} rows); ${notes.join(' | ')}; old copies removed ${pruned}`
  if (failed.length) throw new Error(`Backup failed for ${failed.join(', ')}: ${summary}`)
  return summary
}
