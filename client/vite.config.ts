import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const tokens = JSON.parse(readFileSync(here('../resources/shared/design-tokens.json'), 'utf8'));

/** Writes the design tokens into every page as CSS variables, before anything is drawn. */
const designTokens = (): Plugin => ({
    name: 'design-tokens',
    transformIndexHtml: () => [{
        tag: 'style', injectTo: 'head-prepend',
        children: `:root{${Object.entries(tokens.color).map(([k, v]) => `--${k}:${v}`).join(';')};--r:${tokens.radius.control};--r-panel:${tokens.radius.panel};--font:${tokens.font.family}}`,
    }],
});

/** The service worker with the list of files of this build, so the shop's screens open without internet. */
const offlineShell = (): Plugin => ({
    name: 'offline-shell',
    generateBundle: { order: 'post', handler(_, bundle) {      // after Vite has added the pages themselves
        const files = Object.keys(bundle).filter((f) => !f.startsWith('assets/admin') && f !== 'admin.html' && !f.endsWith('.map'));
        const id = createHash('sha256').update(files.join() + String((bundle['index.html'] as { source?: string })?.source)).digest('hex').slice(0, 12);
        const source = readFileSync(here('src/sw.js'), 'utf8').replace('__FILES__', JSON.stringify(files)).replace('__ID__', id);
        this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    } },
});

/** The phone apps carry their files with them and have no admin. */
const app = !!process.env.VITE_API_URL;

export default defineConfig({
    base: './',
    plugins: [react(), designTokens(), ...(app ? [] : [offlineShell()])],
    resolve: { alias: { '@shared': here('../resources/shared') } },
    server: { fs: { allow: ['..'] }, proxy: { '/api': 'http://127.0.0.1:8000', '/uploads': 'http://127.0.0.1:8000', '/brand': 'http://127.0.0.1:8000', '/fonts': 'http://127.0.0.1:8000' } },
    build: { outDir: process.env.POS_OUT ?? '../public/app', emptyOutDir: true, target: 'es2020', rollupOptions: { input: app ? { index: here('index.html') } : { index: here('index.html'), admin: here('admin.html') } } },
    test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
