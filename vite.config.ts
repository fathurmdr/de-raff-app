import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defaultClientConditions, defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { OCR_CACHE } from './src/ocr/cache.ts'

// Preview with the same headers as production, so a CSP mistake shows up locally.
const vercel = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')) as {
  headers: { headers: { key: string; value: string }[] }[]
}
const headers = Object.fromEntries(vercel.headers[0].headers.map((h) => [h.key, h.value]))

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      // Registered in src/lib/update.ts, which asks before switching to a new version.
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,woff2}', '**/zxing_reader-*.wasm'],
        // Large, and only needed for reading text. Downloaded on first use, see src/ocr.
        globIgnores: ['sw-legacy.js', '**/tesseract-core-*'],
        importScripts: ['sw-legacy.js'],
        runtimeCaching: [
          { urlPattern: /\/assets\/tesseract-core-/, handler: 'CacheFirst', options: { cacheName: OCR_CACHE } },
        ],
      },
      manifest: {
        id: '/',
        name: 'De Raff: Scan & PDF',
        short_name: 'De Raff',
        description: 'Scan dokumen jadi PDF, langsung di HP kamu.',
        lang: 'id',
        start_url: '/',
        display: 'standalone',
        background_color: '#f2f3f5',
        theme_color: '#f2f3f5',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  // Takes the variant of ONNX Runtime that loads its .wasm from our own file list.
  resolve: { conditions: ['onnxruntime-web-use-extern-wasm', ...defaultClientConditions] },
  server: { headers },
  worker: { format: 'es' },
  preview: { headers },
})
