import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const page = read('src/pages/apps/hardshell/index.astro');
const script = page.match(/<script is:inline data-hs-ref [^>]*>([\s\S]*?)<\/script>/)![1];
const refs = page.match(/const refs = \[([^\]]*)\]/)![1].match(/[a-z]+/g)!;
const checkout = 'https://hardshell.aoifuture.com/checkout?';

/** Runs the page's own script for one address, as the browser would. */
function visit(search: string) {
  const links = [`${checkout}plan=solo_monthly`, 'https://github.com/0xshugo/hardshell'].map(href => ({ href }));
  const window: any = { location: { search } };
  const document = {
    addEventListener: (_: string, ready: () => void) => ready(),
    querySelectorAll: () => links,
  };
  // The braces stand in for the function that Astro's define:vars puts around the script.
  runInNewContext(`{${script}}`, { window, document, refs, checkout, URL, URLSearchParams });
  // Vercel Analytics hands over the address without its query.
  const event = { type: 'pageview', url: 'https://aoifuture.com/apps/hardshell/' };
  return { sent: window.webAnalyticsBeforeSend(event), links: links.map(link => link.href) };
}

describe('Hardshell link ref', () => {
  it.each(refs.filter(ref => ref !== 'test'))('carries %s to the visit count and to checkout', ref => {
    const { sent, links } = visit(`?ref=${ref}`);
    expect(sent.url).toBe(`https://aoifuture.com/apps/hardshell/from/${ref}`);
    expect(sent.type).toBe('pageview');
    expect(links).toEqual([`${checkout}plan=solo_monthly&ref=${ref}`, 'https://github.com/0xshugo/hardshell']);
  });

  it.each(['', '?ref=', '?ref=GitHub', '?ref=buyer%40example.com', '?utm_source=x'])('ignores %j', search => {
    const { sent, links } = visit(search);
    expect(sent.url).toBe('https://aoifuture.com/apps/hardshell/');
    expect(links[0]).toBe(`${checkout}plan=solo_monthly`);
  });

  it('does not count our own checks as visits, but still marks their checkout', () => {
    const { sent, links } = visit('?ref=test');
    expect(sent).toBe(null);
    expect(links[0]).toBe(`${checkout}plan=solo_monthly&ref=test`);
  });

  it('does not count coming back from Stripe as a visit, and keeps the ref for another try', () => {
    expect(visit('?checkout=success').sent).toBe(null);
    const { sent, links } = visit('?checkout=canceled&ref=github');
    expect(sent).toBe(null);
    expect(links[0]).toBe(`${checkout}plan=solo_monthly&ref=github`);
  });

  it('stores nothing in the browser, and the privacy policy describes it', () => {
    expect(script).not.toMatch(/cookie|localStorage|sessionStorage/i);
    const policy = read('src/pages/privacy.astro').split('id="hardshell-analytics"')[1].split('</div>')[0];
    expect(policy).toContain('?ref=github');
    expect(policy).toContain('Cookieやブラウザへの保存は使いません');
    expect(policy).toContain('We use no cookies and store nothing in your browser');
  });
});
