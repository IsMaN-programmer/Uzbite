import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'dotenv';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const envPath = fileURLToPath(new URL('../../.env', import.meta.url));
const settings = existsSync(envPath) ? parse(readFileSync(envPath)) : {};
const desktopDir = fileURLToPath(new URL('.', import.meta.url));
const customerDir = fileURLToPath(new URL('../../../apps/frontend', import.meta.url));
const apiPort = process.env.PORT || settings.PORT || 8081;

export default defineConfig(({ mode }) => {
  const browserKey = 'VITE_YANDEX_MAPS_API_KEY';
  const mapKey = process.env[browserKey] ?? (loadEnv(mode, desktopDir, 'VITE_')[browserKey]?.trim()
    || settings[browserKey]?.trim() || loadEnv(mode, customerDir, 'VITE_')[browserKey]?.trim() || '');
  return {
    base: './',
    define: { 'import.meta.env.VITE_YANDEX_MAPS_API_KEY': JSON.stringify(mapKey.trim()) },
    plugins: [react(), tailwindcss()],
    server: {
      host: '127.0.0.1',
      port: Number(process.env.UZBITE_RESTAURANT_WEB_PORT || 8082),
      strictPort: true,
      proxy: {
        '/api': {
          target: `http://127.0.0.1:${apiPort}`,
          changeOrigin: true,
        },
        '/socket.io': {
          target: `http://127.0.0.1:${apiPort}`,
          ws: true,
          changeOrigin: true,
        },
      },
    },
    build: {
      outDir: 'dist',
      chunkSizeWarningLimit: 700,
    },
  };
});
