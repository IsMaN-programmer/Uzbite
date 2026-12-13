import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
const localPort = process.env.UZBITE_WEB_PORT;
const target = `http://127.0.0.1:${process.env.PORT || 8081}`;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: localPort ? '127.0.0.1' : '0.0.0.0',
    port: Number(localPort || 8080),
    strictPort: true,
    proxy: {
      '/api': { target, changeOrigin: true },
      '/socket.io': { target, ws: true, changeOrigin: true },
    },
  },
  build: { chunkSizeWarningLimit: 650 },
});
