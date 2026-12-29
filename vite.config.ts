/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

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

/**
 * Production build only:
 *  - sw.js: offline support. Precaches the app shell (every built file + key public files) so
 *    Lantern opens with no signal; see public/sw-template.js for the caching rules.
 *  - robots.txt and sitemap.xml for the configured site URL (none are published for a domain
 *    the project does not own).
 */
function offlinePlugin(siteUrlRaw: string | undefined): Plugin {
  const site = (siteUrlRaw || '').trim().replace(/\/+$/, '');
  const valid = /^https:\/\//i.test(site);
  return {
    name: 'lantern-offline',
    apply: 'build',
    generateBundle(_opts, bundle) {
      const built = Object.keys(bundle).filter(f => !f.endsWith('.map') && !f.endsWith('.html'));
      const publicFiles = ['/', '/index.html', '/manifest.webmanifest', '/favicon.svg', '/icon-192.png', '/icon-512.png', '/logo-icon.jpg'];
      const precache = [...publicFiles, ...built.map(f => `/${f}`)];
      const version = createHash('sha256').update(precache.join('|')).digest('hex').slice(0, 12);
      const template = fs.readFileSync(path.join(realRoot, 'sw-template.js'), 'utf-8');
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: template.replace('__PRECACHE__', JSON.stringify(precache)).replace('__VERSION__', version),
      });
      this.emitFile({
        type: 'asset',
        fileName: 'robots.txt',
        source: `User-agent: *\nAllow: /\nDisallow: /api/\n${valid ? `Sitemap: ${site}/sitemap.xml\n` : ''}`,
      });
      if (valid) {
        const today = new Date().toISOString().slice(0, 10);
        this.emitFile({
          type: 'asset',
          fileName: 'sitemap.xml',
          source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${site}/</loc><lastmod>${today}</lastmod></url>\n</urlset>\n`,
        });
      }
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ command, mode }) => ({
  ...(command === 'build' ? { root: realRoot } : {}),
  // Keep Vitest hermetic: never load local .env secrets/Firebase config into unit tests.
  ...(mode === 'test' ? { envDir: false as const } : {}),
  plugins: [
    react(),
    siteUrlPlugin(loadEnv(mode, process.cwd(), 'VITE_').VITE_SITE_URL),
    offlinePlugin(loadEnv(mode, process.cwd(), 'VITE_').VITE_SITE_URL),
  ],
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
            if (id.includes('/three/') || id.includes('\\three\\') || id.includes('three@')) return 'vendor-three';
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

