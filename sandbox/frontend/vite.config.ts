import path from 'node:path'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
// Host ports are not written here: they come from the root .env (FRONTEND_PORT,
// BACKEND_PORT - the same pair docker-compose publishes), so a checkout cloned
// onto another port block serves and proxies on its own ports.
export default defineConfig(({ mode }) => {
  const rootEnv = loadEnv(mode, path.resolve(import.meta.dirname, '..'), '')
  const frontendPort = Number(rootEnv.FRONTEND_PORT || 5173)
  const backendPort = rootEnv.BACKEND_PORT || '8000'
  return {
    plugins: [react()],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, './src'),
      },
    },
    server: {
      port: frontendPort,
      proxy: {
        // The backend mounts its API at /api/v1 (API_V1_PREFIX in main.py), so the
        // path is passed through unchanged. Rewriting /api away sent every request
        // one level too high and answered 404.
        '/api': {
          target: `http://localhost:${backendPort}`,
          changeOrigin: true,
        },
      },
    },
  }
})
