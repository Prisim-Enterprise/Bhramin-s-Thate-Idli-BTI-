import type { Env } from './core'

// Daily backup, run by the cron in wrangler.toml (02:00 India time).
// 1. The whole database, as an SQL file: db/YYYY-MM-DD.sql in the BACKUPS bucket.
//    Each table's section empties the table and inserts every row, so running the file puts the data back exactly as it was.
// 2. Bill files: any file in FILES that is not in BACKUPS yet is copied to files/<same key>. The app never deletes files, so this only grows.
// BACKUPS is its own bucket on purpose: the app's /api/files/:key serves only FILES, so no login can download a backup.
//
// Restore (see README): apply the migrations to an empty database, then
//   npx wrangler r2 object get bti-backups/db/YYYY-MM-DD.sql --remote --file restore.sql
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

export async function dumpDatabase(env: Env): Promise<{ sql: string; rows: Record<string, number> }> {
  const tables = (await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all<{ name: string }>()).results
    .map(t => t.name).filter(n => !SKIP_TABLES.has(n) && !n.startsWith('sqlite_') && !n.startsWith('_cf_')) // _cf_ tables are Cloudflare's own and cannot be read
  const out: string[] = [`-- BTI database backup, made ${new Date().toISOString()}`, '-- Run against a database that already has the tables (apply migrations first).', '']
  const rows: Record<string, number> = {}
  for (const t of tables) {
    const res = await env.DB.prepare(`SELECT * FROM ${ident(t)}`).all<Record<string, unknown>>()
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

async function copyNewFiles(env: Env & { BACKUPS: R2Bucket }): Promise<{ copied: number; left: number }> {
  const [source, backedUp] = await Promise.all([listKeys(env.FILES, ''), listKeys(env.BACKUPS, 'files/')])
  const todo = [...source].filter(k => !backedUp.has(`files/${k}`))
  let copied = 0
  for (const key of todo.slice(0, MAX_FILES_PER_RUN)) {
    const obj = await env.FILES.get(key)
    if (!obj) continue
    // Whole file in memory (bills are 20 MB at most): R2 will not take a stream whose length it cannot see.
    await env.BACKUPS.put(`files/${key}`, await obj.arrayBuffer(), { httpMetadata: obj.httpMetadata, customMetadata: obj.customMetadata })
    copied++
  }
  return { copied, left: todo.length - copied }
}

async function pruneOldDumps(env: Env & { BACKUPS: R2Bucket }, today: string): Promise<number> {
  const cutoff = new Date(Date.parse(today) - KEEP_DAILY_DAYS * 86_400_000).toISOString().slice(0, 10)
  const old = [...(await listKeys(env.BACKUPS, 'db/'))].filter(k => {
    const day = k.slice(3, 13) // db/YYYY-MM-DD.sql
    return /^\d{4}-\d{2}-\d{2}$/.test(day) && day < cutoff && !day.endsWith('-01')
  })
  if (old.length) await env.BACKUPS.delete(old)
  return old.length
}

export async function runBackup(full: Env): Promise<string> {
  if (!full.BACKUPS) throw new Error('No BACKUPS bucket bound to this Worker (see wrangler.toml).')
  const env = full as Env & { BACKUPS: R2Bucket }
  const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10) // India date
  const { sql, rows } = await dumpDatabase(env)
  const dbKey = `db/${today}.sql`
  await env.BACKUPS.put(dbKey, sql, { httpMetadata: { contentType: 'application/sql' }, customMetadata: { rows: JSON.stringify(rows) } })
  const files = await copyNewFiles(env)
  const pruned = await pruneOldDumps(env, today)
  const total = Object.values(rows).reduce((a, b) => a + b, 0)
  const note = `${dbKey}: ${total} rows, ${Math.round(sql.length / 1024)} KB; files copied ${files.copied}${files.left ? `, ${files.left} left for next run` : ''}; old copies removed ${pruned}`
  await env.DB.prepare('INSERT INTO audit_log (at, email, action, kind, id) VALUES (?, ?, ?, ?, ?)')
    .bind(new Date().toISOString(), 'system', 'backup', 'backup', note).run()
  return note
}
