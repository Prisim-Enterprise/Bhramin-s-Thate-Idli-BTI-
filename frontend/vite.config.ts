import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * Writes sw.js, which lets the app open without internet (for POS counters). It keeps the page and the files needed
 * to start it. Nothing from the API or sign-in is kept: only this site's own files.
 */
function offlineApp(): Plugin {
  return {
    name: 'offline-app',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        // The first script and everything it always loads. Files loaded later (like the PDF reader) are left out.
        const needed = new Set<string>()
        const add = (name: string) => {
          const f = bundle[name]
          if (!f || needed.has(name)) return
          needed.add(name)
          if (f.type === 'chunk') f.imports.forEach(add)
        }
        for (const f of Object.values(bundle)) {
          if ((f.type === 'chunk' && f.isEntry) || /\.(css|png|svg|woff2)$/.test(f.fileName)) add(f.fileName)
        }
        // File names change whenever their contents do, so the list itself is the version.
        const list = ['/', ...[...needed].sort().map((f) => '/' + f)]
        const cache = 'bti-app-' + list.filter((f) => f !== '/').map((f) => f.replace(/^.*\/|\.\w+$/g, '')).join('_')
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source: `const CACHE = ${JSON.stringify(cache)}
const FILES = ${JSON.stringify(list)}
async function keepFiles() {
  const cache = await caches.open(CACHE)
  for (const file of FILES) {
    const res = await fetch(file, { cache: 'reload' })
    // The host answers a missing file with the page itself: never keep that as a script, style or image.
    const isPage = (res.headers.get('Content-Type') || '').includes('text/html')
    if (!res.ok || isPage !== (file === '/')) throw new Error('Could not keep ' + file)
    await cache.put(file, res)
  }
  await self.skipWaiting()
}
// If any file fails, this version isn't used and the last one stays. The browser tries again on a later visit.
self.addEventListener('install', (e) => e.waitUntil(keepFiles()))
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('bti-app-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin) return
  const kept = (path) => caches.open(CACHE).then((c) => c.match(path))
  if (e.request.mode === 'navigate') {
    // The latest page when there's internet; the kept one when there isn't, or it's too slow.
    const fresh = fetch(e.request)
    const slow = new Promise((resolve) => setTimeout(resolve, 4000)).then(() => kept('/')).then((r) => r || fresh)
    e.respondWith(Promise.race([fresh, slow]).catch(() => kept('/').then((r) => r || Response.error())))
  } else if (FILES.includes(url.pathname)) {
    e.respondWith(kept(url.pathname).then((r) => r || fetch(e.request)))
  }
})
`,
        })
      },
    },
  }
}

// `--mode share` builds a single self-contained page for sharing (see scripts/make-share.mjs).
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), ...(mode === 'share' ? [] : [offlineApp()])],
  // Prepare these up front so the dev server doesn't reload the page the first time a bill is read.
  optimizeDeps: { include: ['pdfjs-dist'] },
  ...(mode === 'share' && {
    base: './',
    build: {
      outDir: 'dist-share',
      assetsInlineLimit: 100_000_000, // embed the logo in the page
      cssCodeSplit: false,
      rollupOptions: { output: { inlineDynamicImports: true } },
    },
  }),
}))
