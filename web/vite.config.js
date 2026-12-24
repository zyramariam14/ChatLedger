import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  // Sends /api calls to the backend
  server: { proxy: { '/api': 'http://127.0.0.1:3000' } },
});
