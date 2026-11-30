// POS tests: bill maths, numbering and the real API code on a real (in-memory) SQLite database. Usage: npm run test:pos
import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const outfile = join(tmpdir(), 'bti-pos-test.mjs')
// esbuild shortens node:sqlite to sqlite, which Node can't find: keep it as written.
await build({
  entryPoints: ['tests/pos.test.ts'], bundle: true, platform: 'node', format: 'esm', target: 'node22', outfile, logLevel: 'warning',
})
const r = spawnSync(process.execPath, ['--no-warnings', '--test', outfile], { stdio: 'inherit' })
process.exit(r.status ?? 1)
