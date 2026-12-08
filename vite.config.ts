/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';

const realRoot = fs.realpathSync(process.cwd());

/**
 * Fills %SITE_URL% in index.html from VITE_SITE_URL. With no (https) site URL configured, tags
 * that need an absolute URL (canonical, og:url, og:image, twitter:image) are dropped and JSON-LD
 * ids become relative, instead of pointing at a domain the project does not own.
 */
function siteUrlPlugin(siteUrlRaw: string | undefined): Plugin {
  const site = (siteUrlRaw || '').trim().replace(/\/+$/, '');
  const valid = /^https:\/\//i.test(site);
  return {
    name: 'lantern-site-url',
    transformIndexHtml(html) {
      if (valid) return html.split('%SITE_URL%').join(site);
      return html
        .split('\n')
        .filter(line => !(line.includes('%SITE_URL%') && /<(link|meta)\b/.test(line)))
        .join('\n')
        .split('%SITE_URL%').join('');
    }
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ command, mode }) => ({
  ...(command === 'build' ? { root: realRoot } : {}),
  plugins: [react(), siteUrlPlugin(loadEnv(mode, process.cwd(), 'VITE_').VITE_SITE_URL)],
  server: {
    port: 5173,
    host: true,
    fs: {
      allow: [process.cwd(), realRoot]
    },
    proxy: {
      '/api': {
        target: process.env.LANTERN_API_PROXY_TARGET || 'http://127.0.0.1:8000',
        changeOrigin: true
      }
    }
  },
  // Vitest: only the TypeScript suites. The *.test.mjs files use node:test (see "test:node").
  test: {
    include: ['tests/**/*.test.ts'],
    exclude: ['node_modules/**', 'dist/**', 'tests/smoke/**']
  },
  build: {
    // Disable production source maps to protect intellectual property and reduce bundle overhead
    sourcemap: false,
    // Target modern evergreen browsers
    target: 'esnext',
    // Warn if chunk exceeds 500kb
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        // Chunk splitting strategy: isolate heavy libraries into dedicated cacheable bundles
        manualChunks(id) {
          if (id.includes('node_modules')) {
            // lucide-react must be checked before the react rule (its path contains "react")
            if (id.includes('lucide-react')) return 'vendor-ui';
            if (/[\\/]node_modules[\\/](\.pnpm[\\/])?(react|react-dom|scheduler)[@\\/]/.test(id)) return 'vendor-react';
            if (id.includes('leaflet') || id.includes('@turf')) return 'vendor-geo';
            if (id.includes('@firebase')) return 'vendor-firebase';
            return 'vendor-misc';
          }
          if (id.includes('puneCorridorGraph')) {
            return 'corridor-geometry';
          }
        }
      }
    }
  }
}));

