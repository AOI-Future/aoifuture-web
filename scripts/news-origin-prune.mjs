#!/usr/bin/env node
// Runs after `astro build`. When /news/ is served from the VPS (origin.json serve_from=vps), the
// Vercel deployment must not contain News files. Vercel serves a static file before it applies
// vercel.json `rewrites` (verified on a preview deployment, 2026-12-12); the News routes now come
// first in `routes`, and this prune keeps a shipped News page from ever shadowing the VPS.
//
// Only prunes on Vercel (VERCEL=1). Local builds, CI (check:news-public) and the VPS origin
// build (NEWS_ORIGIN_BUILD=1) keep the News pages.
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { readOrigin } from '../src/lib/news/origin.mjs';

export function shouldPrune(env, origin) {
  return origin.serve_from === 'vps' && env.VERCEL === '1' && env.NEWS_ORIGIN_BUILD !== '1';
}

export function pruneTargets(root = '.') {
  // News HTML/RSS and the generated News OG cards stay on the VPS; /og/news/ is not pruned
  // because OG image URLs point at www.aoifuture.com/og/news/ (outside the rewrite).
  return [resolve(root, '.vercel/output/static/news'), resolve(root, 'dist/client/news')];
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const origin = readOrigin();
  if (!shouldPrune(process.env, origin)) {
    console.log(`news-origin-prune: keep News pages (serve_from=${origin.serve_from}, VERCEL=${process.env.VERCEL ?? ''})`);
  } else {
    for (const target of pruneTargets()) {
      if (existsSync(target)) rmSync(target, { recursive: true, force: true });
      console.log(`news-origin-prune: removed ${target}`);
    }
  }
}
