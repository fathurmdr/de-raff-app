import { createReadStream, existsSync, readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, normalize } from 'node:path'
import react from '@vitejs/plugin-react'
import { defaultClientConditions, defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { OCR_CACHE } from './src/ocr/cache.ts'
import { version } from './version.ts'

// Preview with the same headers as production, so a CSP mistake shows up locally.
const vercel = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')) as {
  headers: { headers: { key: string; value: string }[] }[]
}
const headers = Object.fromEntries(vercel.headers[0].headers.map((h) => [h.key, h.value]))

/** Serves the fonts, character maps and decoders PDF.js loads by name, under /pdfjs/. */
function pdfjsFiles(): Plugin {
  const root = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))
  const folders = ['cmaps', 'standard_fonts', 'wasm', 'iccs']
  return {
    name: 'pdfjs-files',
    configureServer(server) {
      server.middlewares.use('/pdfjs', (req, res, next) => {
        const path = normalize((req.url ?? '').split('?')[0])
        const file = join(root, path)
        if (!folders.includes(path.split(/[\\/]/)[1]) || !existsSync(file)) return next()
        res.setHeader('Content-Type', path.endsWith('.wasm') ? 'application/wasm' : path.endsWith('.js') ? 'text/javascript' : 'application/octet-stream')
        createReadStream(file).pipe(res)
      })
    },
    generateBundle() {
      for (const folder of folders) {
        for (const file of readdirSync(join(root, folder))) {
          // For scripts inside PDF forms, which the app never runs.
          if (file.startsWith('quickjs')) continue
          this.emitFile({ type: 'asset', fileName: `pdfjs/${folder}/${file}`, source: readFileSync(join(root, folder, file)) })
        }
      }
    },
  }
}

export default defineConfig({
  plugins: [
    react(),
    pdfjsFiles(),
    VitePWA({
      // Registered in src/lib/update.ts, which asks before switching to a new version.
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      workbox: {
        globPatterns: [
          '**/*.{js,mjs,css,html,svg,png,woff2}',
          '**/zxing_reader-*.wasm',
          'assets/qpdf-*.wasm',
          'pdfjs/{standard_fonts,iccs}/*',
          'pdfjs/wasm/*.wasm',
        ],
        // Large, and only needed for reading text. Downloaded on first use, see src/ocr.
        // The PDF.js scripts stand in for browsers without WebAssembly, which can't run the app.
        globIgnores: ['**/tesseract-core-*', 'pdfjs/wasm/*.js', 'sw-legacy.js'],
        importScripts: ['sw-legacy.js'],
        runtimeCaching: [
          { urlPattern: /\/assets\/tesseract-core-/, handler: 'CacheFirst', options: { cacheName: OCR_CACHE } },
          // 168 character maps for older Asian PDFs: kept once one is needed.
          { urlPattern: /\/pdfjs\//, handler: 'CacheFirst', options: { cacheName: 'pdfjs' } },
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
  // The dev server needs inline scripts for hot reload, which the CSP forbids.
  server: { headers: Object.fromEntries(Object.entries(headers).filter(([key]) => key !== 'Content-Security-Policy')) },
  worker: { format: 'es' },
  preview: { headers },
  define: { __VERSION__: JSON.stringify(version()) },
})
