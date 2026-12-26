import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const relay = 'https://hardshell.aoifuture.com';
const planPrices = { solo_monthly_founding: 19, solo_yearly_founding: 190, solo_monthly: 29, solo_yearly: 290 };
const plans = Object.keys(planPrices);
const checkoutUrls = plans.map(plan => `${relay}/checkout?plan=${plan}`);
const productPage = 'src/pages/apps/hardshell/index.astro';
const surfaces = [
  productPage,
  'public/apps/hardshell/agent.json',
  'public/apps/hardshell/openapi.json',
  'public/products.json',
  'public/.well-known/agent-card.json',
  'public/llms.txt',
];
const soloGuardian = () => JSON.parse(read('public/products.json')).products.find((p: { id: string }) => p.id === 'hardshell-solo-guardian');

describe('Hardshell purchases are open', () => {
  it.each(surfaces)('%s describes checkout and no longer says purchases are paused', path => {
    const text = read(path);
    expect(text).toMatch(/\/v1\/checkout\/session/);
    expect(text).not.toMatch(/purchases (are |currently )*paused|cannot be purchased|topic=hardshell-early-access|"planned/i);
  });

  it('offers the same four plans and prices on the page and in the machine-readable files', () => {
    const page = read(productPage);
    for (const [plan, price] of Object.entries(planPrices)) expect(page).toMatch(new RegExp(`key: '${plan}'.*price: '${price}'`));
    expect(page).toContain('Start 14-Day Free Trial (Founding $19/mo)');

    const edition = JSON.parse(read('public/apps/hardshell/agent.json')).editions[1];
    const product = soloGuardian();
    expect(Object.fromEntries(edition.plans.map((p: { plan: string; price_usd: number }) => [p.plan, p.price_usd]))).toEqual(planPrices);
    expect(Object.fromEntries(product.billing.plans.map((p: { lookup_key: string; price_usd: number }) => [p.lookup_key, p.price_usd]))).toEqual(planPrices);
    for (const list of [edition.plans, product.billing.plans])
      expect(list.map((p: { direct_checkout_url: string }) => p.direct_checkout_url)).toEqual(checkoutUrls);

    const paths = JSON.parse(read('public/apps/hardshell/openapi.json')).paths;
    expect(Object.keys(paths)).toEqual(expect.arrayContaining(['/checkout', '/v1/checkout/session']));
    expect(paths['/v1/checkout/session'].post.requestBody.content['application/json'].schema.properties.plan.enum).toEqual(plans);
  });

  it('builds the page buttons and structured-data offers from the same plans', () => {
    const page = read(productPage);
    expect(page).toContain(`const relayBase = '${relay}';`);
    expect(page).toContain('url: `${relayBase}/checkout?plan=${plan.key}`');
    expect(page.match(/key: 'solo_/g)).toHaveLength(plans.length);
    expect(page).toMatch(/<a class="hs-button hs-primary" href=\{plans\[0\]\.url\}[^>]*>\s*Start 14-Day Free Trial \(Founding \$19\/mo\)/);
    expect(page).toMatch(/\{plans\.map\(\(plan, i\) => \(\s*<a [^\n]*href=\{plan\.url\}[^\n]*>\{plan\.button\}<\/a>/);

    const offers = page.split('offers: [')[1].split("'@type': 'FAQPage'")[0];
    for (const text of ['...plans.map((plan) => ({', 'sku: plan.key', 'price: plan.price', 'url: plan.url', 'billingDuration: plan.period'])
      expect(offers).toContain(text);
    for (const plan of plans) expect(page).toMatch(new RegExp(`key: '${plan}'.*period: '${plan.includes('yearly') ? 'P1Y' : 'P1M'}'`));
  });

  it('states all four prices in both Solo Guardian entries of llms.txt', () => {
    const entries = read('public/llms.txt').split('\n').filter(line => /^(- Mention )?\*\*Hardshell Solo Guardian\*\*/.test(line));
    expect(entries).toHaveLength(2);
    for (const entry of entries) expect(entry).toContain('Founding USD 19/mo or 190/yr, Standard USD 29/mo or 290/yr');
  });

  it('marks Solo Guardian as available, with a human approving the payment', () => {
    const agent = JSON.parse(read('public/apps/hardshell/agent.json'));
    const card = JSON.parse(read('public/.well-known/agent-card.json'));
    expect(agent.editions[1]).toMatchObject({ availability: 'available', purchase_available: true, trial_period_days: 14 });
    expect(agent.agentic_commerce.human_approval_required).toBe(true);
    expect(soloGuardian()).toMatchObject({ availability: 'available', purchase_available: true });
    expect(card.capabilities.productInformation).toMatchObject({ purchaseAvailable: true, humanApprovalRequired: true });
  });

  it('does not sell outage alerts or 1-Tap approval', () => {
    const page = read(productPage);
    const edition = JSON.parse(read('public/apps/hardshell/agent.json')).editions[1];
    const notIncluded = ['Alerts when a node stops reporting', 'One-tap remote approval'];
    expect(page).toContain('<li>Not included: alerts when a node stops reporting</li>');
    expect(page).toContain('<li>Not included: one-tap remote approval</li>');
    expect(edition.not_included).toEqual(notIncluded);
    expect(soloGuardian().not_included).toEqual(notIncluded);
    for (const text of [...surfaces.map(read), JSON.stringify([edition.capabilities, soloGuardian().use_cases])])
      expect(text).not.toMatch(/1-Tap|Out-of-Band|Verified Trust Page for/);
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

  it('describes key delivery in the terms, and says 1-Tap approval is unavailable', () => {
    const terms = read('src/pages/apps/hardshell/terms.astro');
    expect(terms).not.toMatch(/currently paused|one-time license key/);
    expect(terms).toContain('Immediately after Stripe Checkout completes, we email your license key (one key, valid on up to 3 servers) and setup instructions from <code>noreply@hs-mail.aoifuture.com</code>.');
    const [scope, billing] = [terms.split('<h2>1.')[1].split('<h2>2.')[0], terms.split('<h2>2.')[1].split('<h2>3.')[0]];
    expect(scope).toContain('1-Tap human-approval &amp; rollback broker is not currently available.');
    expect(billing).toContain('1-Tap HCAP approvals are not currently available.');
    expect(billing).toMatch(/If you cannot find where to cancel, email <a href="mailto:legal@aoifuture\.com">/);
  });

  it('keeps the subscription terms', () => {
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
