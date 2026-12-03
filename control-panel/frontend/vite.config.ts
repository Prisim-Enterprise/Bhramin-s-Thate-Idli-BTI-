import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// The Prisim Control Panel: its own app and address, built from this folder.
// It reuses the BTI app's shared code (sign-in, roles, UI, data) from software/frontend/src through "@bti/...".
const app = fileURLToPath(new URL('../../software/frontend/src', import.meta.url))

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@bti': app },
    // Files from software/ must use this app's copy of each package, never a second one.
    dedupe: ['react', 'react-dom', 'react-router-dom', 'lucide-react', '@supabase/supabase-js', 'recharts', 'pdfjs-dist'],
  },
  server: { port: 5174, strictPort: true, fs: { allow: ['.', app] } },
  optimizeDeps: { include: ['pdfjs-dist'] },
})
