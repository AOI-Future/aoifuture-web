import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const signUp = '/contact?topic=hardshell-early-access';
const surfaces = [
  'src/pages/apps/hardshell/index.astro',
  'public/apps/hardshell/agent.json',
  'public/apps/hardshell/openapi.json',
  'public/products.json',
  'public/.well-known/agent-card.json',
  'public/llms.txt',
];

describe('Hardshell purchases are paused', () => {
  it.each(surfaces)('%s links to early access and not to checkout', path => {
    const text = read(path);
    expect(text).toContain(signUp);
    expect(text).not.toMatch(/hardshell\.aoifuture\.com\/(v1\/)?checkout|direct_checkout_url|"\/(v1\/)?checkout/);
  });

  it('marks Solo Guardian as in preparation in structured data', () => {
    const agent = JSON.parse(read('public/apps/hardshell/agent.json'));
    const catalog = JSON.parse(read('public/products.json'));
    const card = JSON.parse(read('public/.well-known/agent-card.json'));
    const product = catalog.products.find((p: { id: string }) => p.id === 'hardshell-solo-guardian');
    expect(agent.early_access.purchase_available).toBe(false);
    expect(agent.editions[1].availability).toBe('in-preparation');
    expect(product.availability).toBe('in-preparation');
    expect(product.purchase_available).toBe(false);
    expect(card.capabilities.productInformation.purchaseAvailable).toBe(false);
  });
});
