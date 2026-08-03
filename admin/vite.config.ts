import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// envDir 指向项目根目录，与后端共用同一个 .env
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, root, '')
  return {
    plugins: [react(), tailwindcss()],
    envDir: root,
    server: {
      port: Number(env.WEB_PORT || 5173),
      strictPort: true,
    },
  }
})
