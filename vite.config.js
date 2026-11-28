import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'path'

export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    rollupOptions: {
      // index.html = app de caja (Electron); tabla.html = tabla de carnicero (navegador en la red local)
      input: {
        main: resolve(__dirname, 'index.html'),
        tabla: resolve(__dirname, 'tabla.html'),
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    // En desarrollo la tabla se abre desde Vite y su API vive en el servidor de tablas de Electron.
    proxy: { '/api': 'http://localhost:4500' },
  },
})
