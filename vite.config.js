import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: process.env.GITHUB_ACTIONS === 'true' ? '/wisal2/' : '/',
  // Android 9 devices may use older Chromium/WebView builds. Transpile modern
  // syntax (notably optional chaining and nullish coalescing) for Chrome 69.
  build: {
    target: 'chrome69',
    cssTarget: 'chrome69',
  },
});
