import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    proxy: {
      '/chat': 'http://localhost:3000',
      '/mcp': 'http://localhost:3000',
    },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
