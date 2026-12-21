// @ts-check
import { defineConfig } from 'astro/config';

import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';

import vercel from '@astrojs/vercel';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { resolveNewsPublicationMode } from './src/lib/news/publication-mode.mjs';
import { NEWS_ASSETS_PREFIX } from './src/lib/news/origin.mjs';

const newsMode = resolveNewsPublicationMode(process.env.VERCEL_ENV);
const reviewOnlyNewsPaths = new Set();
// Withdrawn Editions keep a noindex notice page and never enter the sitemap, in either mode.
for (const name of readdirSync(resolve('src/content/news/editions')).filter((entry) => entry.endsWith('.json'))) {
  const edition = JSON.parse(readFileSync(resolve('src/content/news/editions', name), 'utf8'));
  if (edition.publication_status === 'withdrawn'
    || (newsMode === 'production' && edition.publication_status !== 'public')) {
    reviewOnlyNewsPaths.add(`/news/${edition.edition_id}/`);
  }
}
if (newsMode === 'production') {
  for (const name of readdirSync(resolve('src/content/news/contexts')).filter((entry) => entry.endsWith('.json'))) {
    const context = JSON.parse(readFileSync(resolve('src/content/news/contexts', name), 'utf8'));
    if (context.publication_status !== 'public') reviewOnlyNewsPaths.add(`/news/context/${context.slug}/`);
  }
}

// The VPS news-origin build (NEWS_ORIGIN_BUILD=1) serves its hashed assets from /news/_origin/,
// so they travel through the same /news/* rewrite and never collide with Vercel's own /_astro/.
const newsOriginBuild = process.env.NEWS_ORIGIN_BUILD === '1';

// https://astro.build/config
export default defineConfig({
  site: 'https://aoifuture.com',
  integrations: [react(), sitemap({
    filter: (page) => !page.includes('/consulting')
      && !reviewOnlyNewsPaths.has(new URL(page).pathname),
  })],

  vite: {
    plugins: [tailwindcss()],
    optimizeDeps: { include: ['react-dom/client'] }
  },

  devToolbar: { enabled: false },
  ...(newsOriginBuild ? { build: { assetsPrefix: NEWS_ASSETS_PREFIX } } : {}),
  output: 'server',
  adapter: vercel()
});