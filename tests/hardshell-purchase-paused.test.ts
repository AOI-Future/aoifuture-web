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

  it('does not invite Team pilot or paid-trial requests', () => {
    const team = read('src/pages/apps/hardshell/index.astro').split('id="team"')[1].split('</section>')[0];
    expect(team).toContain('You cannot buy it right now, and we are not taking requests for paid trials.');
    expect(team).toContain('href="/apps/hardshell/team-sample/"');
    expect(team).not.toMatch(/pilot|\/contact/i);

    const product = JSON.parse(read('public/products.json')).products.find((p: { id: string }) => p.id === 'hardshell-business');
    expect(product).toMatchObject({ availability: 'in-preparation', purchase_available: false, price: null });
    const llms = read('public/llms.txt').split('\n').find(line => line.startsWith('**Hardshell Team'))!;
    for (const text of [JSON.stringify(product), llms]) {
      expect(text).toContain('https://aoifuture.com/apps/hardshell/team-sample/');
      expect(text).not.toMatch(/consult|IdP|RBAC/i);
    }
  });

  it('tells terms readers that purchases are paused and 1-Tap approval is unavailable', () => {
    const terms = read('src/pages/apps/hardshell/terms.astro');
    const notice = terms.indexOf('New purchases of Hardshell Solo Guardian are currently paused.');
    expect(notice).toBeGreaterThan(-1);
    expect(notice).toBeLessThan(terms.indexOf('<h2>1.'));
    const [scope, billing] = [terms.split('<h2>1.')[1].split('<h2>2.')[0], terms.split('<h2>2.')[1].split('<h2>3.')[0]];
    expect(scope).toContain('1-Tap human-approval &amp; rollback broker is not currently available.');
    expect(billing).toContain('1-Tap HCAP approvals are not currently available.');
    expect(billing).toMatch(/If you cannot find where to cancel, email <a href="mailto:legal@aoifuture\.com">/);
  });

  it('keeps the existing subscriber terms', () => {
    const terms = read('src/pages/apps/hardshell/terms.astro');
    for (const text of [
      '<strong>$19/month</strong> or <strong>$190/year</strong>',
      '<strong>$29/month</strong> or <strong>$290/year</strong>',
      'New subscriptions include a 14-day free trial.',
      'Cancel or manage your plan anytime via the Stripe Customer Portal.',
      'fees paid after the trial ends are non-refundable and non-prorated',
      'TOTAL SUBSCRIPTION FEES ACTUALLY PAID BY YOU TO US',
    ]) expect(terms).toContain(text);
  });

  it('describes the single early-access notice in both the form and the privacy policy', () => {
    const contact = read('src/pages/contact.astro');
    const purposes = read('src/pages/privacy.astro').split('id="purpose"')[1].split('</section>')[0];
    const inquiries = read('src/pages/privacy.astro').split('id="consulting"')[1].split('</section>')[0];
    expect(contact).toContain('to send one notice when early access opens');
    expect(contact).toContain('案内開始時の1回のご連絡');
    expect(purposes).toContain('案内開始時の1回のご連絡');
    expect(inquiries).toContain('Hardshell Solo Guardianの先行案内');
    expect(inquiries).toContain('案内を開始するときに1回だけご連絡するため');
  });
});
