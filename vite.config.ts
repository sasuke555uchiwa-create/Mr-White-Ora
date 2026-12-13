import fs from 'fs';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    if (mode === 'production') {
      let configSiteKey = '';
      try {
        const cfg = JSON.parse(
          fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8')
        ) as { recaptchaSiteKey?: string };
        configSiteKey = (cfg.recaptchaSiteKey || '').trim();
      } catch {
        // Optional config check
      }
      const siteKey = (env.VITE_FIREBASE_APPCHECK_SITE_KEY || configSiteKey).trim();
      if (!siteKey) {
        if (process.env.REQUIRE_APP_CHECK === 'true') {
          throw new Error(
            'Production build failed: VITE_FIREBASE_APPCHECK_SITE_KEY is required when REQUIRE_APP_CHECK=true.'
          );
        }
        console.warn(
          '[BLACKSITE] VITE_FIREBASE_APPCHECK_SITE_KEY is unset; online Cloud Functions enforce App Check in production.'
        );
      }
    }
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          'Pragma': 'no-cache',
          'Expires': '0',
        }
      },
      plugins: [react()],
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        },
        dedupe: ['react', 'react-dom'],
      },
      optimizeDeps: {
        include: [
          'react',
          'react-dom',
          'react-dom/client',
          'react/jsx-runtime',
          'react/jsx-dev-runtime',
          'framer-motion',
          'lucide-react',
        ],
      },
      build: {
        rollupOptions: {
          output: {
            entryFileNames: `assets/[name]-[hash]-${Date.now()}.js`,
            chunkFileNames: `assets/[name]-[hash]-${Date.now()}.js`,
            assetFileNames: `assets/[name]-[hash]-${Date.now()}.[ext]`
          }
        }
      }
    };
});
