import { defineConfig } from 'vite'

export default defineConfig({
  appType: 'spa',
  build: {
    rollupOptions: {
      input: { main: 'index.html', brand: 'brand.html' },
    },
  },
  server: {
    proxy: { '/v1': { target: 'http://127.0.0.1:8787', changeOrigin: false } },
  },
})
