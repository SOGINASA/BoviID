import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'
import { mockApi } from './mock/server'

// VITE_MOCK=1 → API is served by the dev mock built from data/*.xlsx.
// Otherwise /api is proxied to the Go API (VITE_API_URL, default :8080).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const mock = env.VITE_MOCK === '1'
  return {
    plugins: [react(), ...(mock ? [mockApi()] : [])],
    resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
    server: {
      port: 5173,
      proxy: mock ? undefined : { '/api': { target: env.VITE_API_URL ?? 'http://localhost:8080', changeOrigin: true } },
    },
    build: { outDir: 'dist', sourcemap: true },
  }
})
