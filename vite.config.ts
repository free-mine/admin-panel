import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    proxy: { '/api': { target: 'http://127.0.0.1:3000' } },
  },
  test: {
    include: ['src/**/*.test.ts'],
    pool: 'threads',
    environment: 'node',
    clearMocks: true,
    restoreMocks: true,
  },
})
