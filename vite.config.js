import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { handleApi } from './server.js'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Functions read GEMINI_API_KEY from process.env, which Vite does not fill from .env.local.
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''))

  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'api-functions',
        configureServer(server) {
          server.middlewares.use((req, res, next) =>
            req.url.startsWith('/api/')
              ? handleApi(req, res, (name) => server.ssrLoadModule(`/api/${name}.js`))
              : next(),
          )
        },
      },
    ],
  }
})
