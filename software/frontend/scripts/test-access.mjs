// Central Kitchen / outlet access tests, bundled with esbuild like test-recon.mjs. Usage: npm run test:access
// access.test.ts runs the real API code from ../backend; switch.test.ts runs the dashboard's data store.
import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const files = []
for (const name of ['access', 'switch', 'hotel']) {
  const outfile = join(tmpdir(), `bti-${name}-test.mjs`)
  await build({
    entryPoints: [`tests/${name}.test.ts`],
    bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'warning',
    define: { 'import.meta.env': JSON.stringify({ VITE_SUPABASE_URL: '', VITE_SUPABASE_PUBLISHABLE_KEY: '', VITE_API_URL: '', VITE_SHARE: '', VITE_DEMO: '' }) },
    // React is CommonJS and asks for "process"-style requires; give the bundle a require.
    banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
    plugins: [{ name: 'offline', setup(b) {
      b.onResolve({ filter: /[/]supabase$/ }, () => ({ path: resolve('tests/stubs/supabase.ts') }))
      if (name === 'switch') b.onResolve({ filter: /lib[/]api$/ }, () => ({ path: resolve('tests/stubs/api.ts') }))
    } }],
  })
  files.push(outfile)
}
const r = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' })
process.exit(r.status ?? 1)
