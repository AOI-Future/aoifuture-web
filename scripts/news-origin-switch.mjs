#!/usr/bin/env node
// Switch where /news/ is served from, changing src/content/news/origin.json and the News rewrite
// block of vercel.json together (FSA news-renewal design §6.7).
//   node scripts/news-origin-switch.mjs --to vps|vercel [--check]
// --check exits 1 when the two files disagree, without writing.
import { readFileSync, writeFileSync } from 'node:fs';
import { originConsistent, switchOrigin } from '../src/lib/news/origin.mjs';

const args = process.argv.slice(2);
const originPath = 'src/content/news/origin.json';
const vercelPath = 'vercel.json';
const origin = JSON.parse(readFileSync(originPath, 'utf8'));
const vercel = JSON.parse(readFileSync(vercelPath, 'utf8'));
const write = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

if (args.includes('--check')) {
  if (!originConsistent({ origin, vercel })) {
    console.error(`origin.json (serve_from=${origin.serve_from}) and vercel.json News routes disagree; run news-origin-switch --to ${origin.serve_from}`);
    process.exit(1);
  }
  console.log(`news origin consistent: serve_from=${origin.serve_from}`);
  process.exit(0);
}
const to = args[args.indexOf('--to') + 1];
if (!args.includes('--to') || !to) {
  console.error('usage: news-origin-switch.mjs --to vps|vercel [--check]');
  process.exit(2);
}
const next = switchOrigin({ origin, vercel }, to);
write(originPath, next.origin);
write(vercelPath, next.vercel);
console.log(`news origin: ${origin.serve_from} -> ${to}`);
