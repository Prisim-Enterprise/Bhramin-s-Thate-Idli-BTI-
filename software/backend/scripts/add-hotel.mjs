// Connect a hotel added in the Control Panel: npm run add-hotel -- <hotel code> [--dry-run]   (in software/backend)
//
// A hotel added in the Control Panel starts in "setup": it is on PRISIM's list, with its first admin login, but has
// no database or file bucket yet. This makes them on Cloudflare and switches the hotel on:
//   1. checks the hotel is on the list and still in setup
//   2. makes the database prisim-<code> and the bucket prisim-<code>-files (left alone if they already exist)
//   3. adds them to both Workers' wrangler.toml (DB_<CODE> and FILES_<CODE>; the Control Panel gets the database only)
//   4. makes the tables in the new database (migrations/)
//   5. deploys both Workers, so they can open the new database
//   6. marks the hotel active and writes it in the hotel's log
// Afterwards, commit the two wrangler.toml files so the next deploy keeps the hotel connected.
// --dry-run shows what would happen and changes nothing. Needs wrangler signed in to PRISIM's Cloudflare account.

import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const backend = join(here, '..')
const repo = join(backend, '../..')
const controlBackend = join(repo, 'control-panel/backend')
const appToml = join(backend, 'wrangler.toml')
const controlToml = join(controlBackend, 'wrangler.toml')
const wranglerBin = join(backend, 'node_modules/wrangler/bin/wrangler.js')

const args = process.argv.slice(2)
const dry = args.includes('--dry-run')
const id = args.find((a) => !a.startsWith('--'))?.toLowerCase()

function stop(msg) {
  console.error('\n✖ ' + msg)
  process.exit(1)
}
if (!id || !/^[a-z][a-z0-9]{1,19}$/.test(id)) stop('Give the hotel code, as shown in the Control Panel: npm run add-hotel -- <code> [--dry-run]')

const DB_BINDING = `DB_${id.toUpperCase()}`
const FILES_BINDING = `FILES_${id.toUpperCase()}`
const DB_NAME = `prisim-${id}`
const BUCKET = `prisim-${id}-files`

const step = (n, text) => console.log(`\n${n}. ${text}`)
const say = (text) => console.log('   ' + text)

/** Run wrangler; returns its output. In a dry run, commands that change things are only shown. */
function wrangler(argv, { cwd = backend, changes = true, quiet = false } = {}) {
  if (dry && changes) { say('(dry run) would run: wrangler ' + argv.join(' ')); return '' }
  try {
    return execFileSync(process.execPath, [wranglerBin, ...argv], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (e) {
    if (!quiet) console.error(String(e.stdout ?? '') + String(e.stderr ?? ''))
    throw e
  }
}
const platformSql = (sql, changes = false) => {
  const out = wrangler(['d1', 'execute', 'prisim-platform', '--remote', '--json', '--command', sql], { changes })
  return out ? JSON.parse(out)[0]?.results ?? [] : []
}

console.log(`Connecting hotel "${id}"${dry ? ' (dry run: nothing will be changed)' : ''}`)

// 0. The two wrangler.toml files must have no other changes, so what gets committed afterwards is only this hotel.
const dirty = execFileSync('git', ['status', '--porcelain', '--', appToml, controlToml], { cwd: repo, encoding: 'utf8' }).trim()
if (dirty) stop('wrangler.toml has changes that are not committed. Commit or undo them first:\n' + dirty)

step(1, "Checking the hotel on PRISIM's list")
const [hotel] = platformSql(`SELECT id, name, status, db_binding, files_binding FROM hotels WHERE id = '${id}'`)
if (!hotel) stop(`There is no hotel "${id}" on PRISIM. Add it in the Control Panel (Hotels → Add a hotel) first.`)
if (hotel.db_binding !== DB_BINDING || hotel.files_binding !== FILES_BINDING) stop(`${hotel.name} uses ${hotel.db_binding} / ${hotel.files_binding}, not ${DB_BINDING} / ${FILES_BINDING}: it isn't one this command sets up.`)
if (hotel.status !== 'setup') stop(`${hotel.name} is already ${hotel.status}: nothing to set up.`)
say(`${hotel.name}: in setup, as expected.`)

step(2, `Making the database ${DB_NAME} and the bucket ${BUCKET}`)
const findDb = () => JSON.parse(wrangler(['d1', 'list', '--json'], { changes: false })).find((d) => d.name === DB_NAME)
let db = findDb()
if (db) say(`The database ${DB_NAME} already exists: using it.`)
else {
  wrangler(['d1', 'create', DB_NAME])
  db = dry ? { uuid: '<new database id>' } : findDb()
  if (!db) stop(`The database ${DB_NAME} was not found after making it.`)
  say(`Made the database ${DB_NAME}.`)
}
const dbId = db.uuid ?? db.database_id ?? db.id
try {
  wrangler(['r2', 'bucket', 'create', BUCKET], { quiet: true })
  if (!dry) say(`Made the bucket ${BUCKET}.`)
} catch (e) {
  if (!/already exists|already own/i.test(String(e.stdout ?? '') + String(e.stderr ?? ''))) { console.error(String(e.stderr ?? '')); stop(`Could not make the bucket ${BUCKET}.`) }
  say(`The bucket ${BUCKET} already exists: using it.`)
}

step(3, 'Adding them to both Workers (wrangler.toml)')
const HEADER = '# ---- Hotels added with npm run add-hotel: each has its own database (and, in the app API, its own bucket) ----'
const addTo = (file, block) => {
  let s = readFileSync(file, 'utf8')
  if (s.includes(`binding = "${DB_BINDING}"`)) { say(`${file.replace(repo, '').slice(1)} already has ${DB_BINDING}.`); return }
  if (!s.includes(HEADER)) s = s.trimEnd() + '\n\n' + HEADER + '\n'
  s = s.trimEnd() + '\n\n' + block.trim() + '\n'
  if (dry) say(`(dry run) would add to ${file.replace(repo, '').slice(1)}:\n${block.trim().replace(/^/gm, '      ')}`)
  else { writeFileSync(file, s); say(`Added to ${file.replace(repo, '').slice(1)}.`) }
}
const dbBlock = (withMigrations) => `
# ${hotel.name}
[[d1_databases]]
binding = "${DB_BINDING}"
database_name = "${DB_NAME}"
database_id = "${dbId}"${withMigrations ? '\nmigrations_dir = "migrations"' : ''}`
addTo(appToml, dbBlock(true) + `

[[r2_buckets]]
binding = "${FILES_BINDING}"
bucket_name = "${BUCKET}"`)
addTo(controlToml, dbBlock(false))

step(4, `Making the tables in ${DB_NAME}`)
wrangler(['d1', 'migrations', 'apply', DB_NAME, '--remote'])
if (!dry) say('Done.')

step(5, 'Deploying both Workers')
wrangler(['deploy'], { cwd: backend })
if (!dry) say('PRISIM app API deployed.')
wrangler(['deploy'], { cwd: controlBackend })
if (!dry) say('Control Panel API deployed.')

step(6, `Switching ${hotel.name} on`)
const now = new Date().toISOString()
platformSql(`UPDATE hotels SET status = 'active', updated_at = '${now}', updated_by = 'npm run add-hotel' WHERE id = '${id}' AND status = 'setup'`, true)
platformSql(`INSERT INTO platform_log (at, email, hotel, action, detail) VALUES ('${now}', 'npm run add-hotel', '${id}', 'hotel-connect', 'database ${DB_NAME} and bucket ${BUCKET} connected; active')`, true)
if (!dry) say('Active. Its admin can sign in to the PRISIM app now.')

console.log(dry
  ? '\nDry run finished: nothing was changed.'
  : `\n✔ ${hotel.name} is on PRISIM.\n  Now commit the two wrangler.toml files, so the next deploy keeps it connected:\n    git add software/backend/wrangler.toml control-panel/backend/wrangler.toml\n    git commit -m "Connect hotel ${id}"`)
