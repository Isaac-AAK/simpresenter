import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { version } from './package.json'

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        // The NDI and speech helpers run as their own processes, so they're built as separate files.
        input: { index: resolve('src/main/index.ts'), ndiWorker: resolve('src/main/ndiWorker.ts'), listenWorker: resolve('src/main/listenWorker.ts') }
      }
    }
  },
  preload: {},
  renderer: {
    plugins: [react()],
    // Shown in Settings → About.
    define: { __APP_VERSION__: JSON.stringify(version) },
    build: {
      rollupOptions: {
        input: {
          control: resolve('src/renderer/control.html'),
          audience: resolve('src/renderer/audience.html'),
          stage: resolve('src/renderer/stage.html'),
          led: resolve('src/renderer/led.html'),
          lower: resolve('src/renderer/lower.html'),
          lan: resolve('src/renderer/lan.html')
        }
      }
    }
  }
})
