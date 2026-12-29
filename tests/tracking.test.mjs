import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const analyticsSrc = readFileSync(join(root, 'js/analytics.js'), 'utf8');
const mainSrc = readFileSync(join(root, 'js/main.js'), 'utf8');
const leadClientSrc = readFileSync(join(root, 'js/lead.js'), 'utf8');
const dealSrc = readFileSync(join(root, 'js/submit-deal.js'), 'utf8');
const llms = readFileSync(join(root, 'llms.txt'), 'utf8');

function memoryStorage(seed = {}) {
  const data = { ...seed };
  return {
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    setItem(key, value) {
      data[key] = String(value);
    },
    removeItem(key) {
      delete data[key];
    },
  };
}

function createSandbox(hostname, extras = {}) {
  const scripts = [];
  const listeners = [];
  const location = {
    hostname,
    pathname: extras.pathname || '/contact.html',
    search: extras.search || '',
    href: 'https://' + (hostname || 'local') + (extras.pathname || '/contact.html') + (extras.search || ''),
  };
  const document = {
    head: {
      appendChild(el) {
        scripts.push(el);
        return el;
      },
    },
    createElement() {
      return { async: false, src: '' };
    },
    querySelector(sel) {
      return extras.querySelector ? extras.querySelector(sel) : null;
    },
    querySelectorAll() {
      return [];
    },
    addEventListener(type, fn) {
      listeners.push({ type, fn });
    },
    body: {},
    readyState: 'complete',
    documentElement: { classList: { add() {} } },
    referrer: extras.referrer || '',
  };
  const sandbox = {
    window: null,
    document,
    location,
    console,
    Date,
    Object,
    String,
    Array,
    Math,
    JSON,
    Error,
    Promise,
    encodeURIComponent,
    decodeURIComponent,
    setTimeout,
    clearTimeout,
    requestIdleCallback: (fn) => fn(),
    addEventListener(type, fn) {
      listeners.push({ type, fn, target: 'window' });
    },
    FormData: extras.FormData,
    fetch: extras.fetch,
    navigator: extras.navigator || {},
    localStorage: extras.localStorage || memoryStorage({ ac_consent: extras.consent === undefined ? 'accepted' : extras.consent }),
    sessionStorage: extras.sessionStorage || memoryStorage(),
    scripts,
    listeners,
  };
  sandbox.window = sandbox;
  vm.runInNewContext(extras.analyticsSrc || analyticsSrc, sandbox, { filename: 'js/analytics.js' });
  return sandbox;
}

function withIds(src, ids) {
  return src
    .replace("var META_PIXEL_ID = '';", "var META_PIXEL_ID = '" + (ids.meta || '') + "';")
    .replace("var GOOGLE_ADS_ID = '';", "var GOOGLE_ADS_ID = '" + (ids.ads || '') + "';")
    .replace("var GOOGLE_ADS_LEAD_LABEL = '';", "var GOOGLE_ADS_LEAD_LABEL = '" + (ids.label || '') + "';");
}

test('shipped pixel IDs stay empty and dormant', () => {
  assert.match(analyticsSrc, /var META_PIXEL_ID = '';/);
  assert.match(analyticsSrc, /var GOOGLE_ADS_ID = '';/);
  assert.match(analyticsSrc, /var GOOGLE_ADS_LEAD_LABEL = '';/);
  assert.doesNotMatch(analyticsSrc, /META_PIXEL_ID = '[0-9]+'/);
  assert.doesNotMatch(analyticsSrc, /GOOGLE_ADS_ID = 'AW-/);
  const sandbox = createSandbox('assemble.capital');
  assert.equal(sandbox.fbq, undefined);
  assert.equal(sandbox.scripts.some((script) => String(script.src).includes('fbevents.js')), false);
  assert.equal(sandbox.scripts.some((script) => String(script.src).includes('AW-')), false);
  sandbox.assembleTrack('generate_lead', { form_name: 'investor_network' });
  assert.equal(sandbox.fbq, undefined);
});

test('GPC keeps GA4 off on production hosts even after a stored accept', () => {
  const sandbox = createSandbox('assemble.capital', {
    navigator: { globalPrivacyControl: true },
    localStorage: memoryStorage({ ac_consent: 'accepted' }),
  });
  assert.equal(sandbox.assembleGaEnabled, false);
  assert.equal(sandbox.scripts.some((script) => String(script.src).includes('G-676QQYXN22')), false);
});

test('configured Meta Pixel stays off outside production and when GPC is on', () => {
  const src = withIds(analyticsSrc, { meta: '123456789012345' });
  const preview = createSandbox('assemble-capital.vercel.app', { analyticsSrc: src });
  assert.equal(preview.fbq, undefined);
  assert.equal(preview.scripts.length, 0);

  const gpc = createSandbox('assemble.capital', {
    analyticsSrc: src,
    navigator: { globalPrivacyControl: true },
  });
  assert.equal(gpc.assembleGaEnabled, false);
  assert.equal(gpc.fbq, undefined);
  assert.equal(gpc.scripts.some((script) => String(script.src).includes('fbevents.js')), false);
  gpc.assembleTrack('generate_lead', { form_name: 'investor_network' });
  assert.equal(gpc.fbq, undefined);
});

test('configured Meta Pixel loads on production and fires Lead with the form name', () => {
  const src = withIds(analyticsSrc, { meta: '123456789012345' });
  const sandbox = createSandbox('www.assemble.capital', { analyticsSrc: src });
  assert.equal(typeof sandbox.fbq, 'function');
  assert.equal(sandbox.scripts.some((script) => script.src === 'https://connect.facebook.net/en_US/fbevents.js'), true);
  const queued = sandbox.fbq.queue.map((args) => Array.from(args));
  assert.deepEqual(queued[0], ['init', '123456789012345']);
  assert.deepEqual(queued[1], ['track', 'PageView']);
  sandbox.assembleTrack('generate_lead', { form_name: 'submit_a_deal', email: 'pat@example.com' });
  const lead = sandbox.fbq.queue.map((args) => Array.from(args)).find((row) => row[1] === 'Lead');
  assert.deepEqual(JSON.parse(JSON.stringify(lead)), ['track', 'Lead', { content_name: 'submit_a_deal' }]);
});

test('configured Google Ads conversion stays dormant until ID and label exist', () => {
  const incomplete = createSandbox('assemble.capital', {
    analyticsSrc: withIds(analyticsSrc, { ads: 'AW-123456789' }),
  });
  incomplete.assembleTrack('generate_lead', { form_name: 'investor_network' });
  const incompleteEvents = Array.from(incomplete.dataLayer, (args) => Array.from(args));
  assert.equal(incompleteEvents.some((row) => row[1] === 'conversion'), false);

  const ready = createSandbox('assemble.capital', {
    analyticsSrc: withIds(analyticsSrc, { ads: 'AW-123456789', label: 'LeadLabel_1' }),
  });
  ready.assembleTrack('generate_lead', { form_name: 'investor_network' });
  const events = Array.from(ready.dataLayer, (args) => Array.from(args)).map((row) => JSON.parse(JSON.stringify(row)));
  assert.equal(events.some((row) => row[0] === 'config' && row[1] === 'AW-123456789'), true);
  assert.deepEqual(events.find((row) => row[1] === 'conversion'), [
    'event',
    'conversion',
    { send_to: 'AW-123456789/LeadLabel_1' },
  ]);
});

test('first-touch attribution persists and session capture records campaign fields', () => {
  const localStorage = memoryStorage();
  const first = createSandbox('assemble.capital', {
    pathname: '/',
    search: '?utm_source=google&utm_medium=cpc&utm_campaign=brand&gclid=Cj0TEST',
    referrer: 'https://www.google.com/',
    localStorage,
    sessionStorage: memoryStorage(),
  });
  const firstTouch = JSON.parse(JSON.stringify(first.assembleAttribution()));
  assert.equal(firstTouch.first_touch.utm_source, 'google');
  assert.equal(firstTouch.first_touch.gclid, 'Cj0TEST');
  assert.equal(firstTouch.first_touch.landing_page, '/?utm_source=google&utm_medium=cpc&utm_campaign=brand&gclid=Cj0TEST');
  assert.equal(firstTouch.session.utm_campaign, 'brand');
  assert.equal(firstTouch.first_touch.referrer, 'https://www.google.com/');

  const later = createSandbox('assemble.capital', {
    pathname: '/contact.html',
    search: '?fbclid=IwARTEST',
    referrer: 'https://assemble.capital/',
    localStorage,
    sessionStorage: memoryStorage(),
  });
  const laterTouch = JSON.parse(JSON.stringify(later.assembleAttribution()));
  assert.equal(laterTouch.first_touch.utm_source, 'google');
  assert.equal(laterTouch.first_touch.gclid, 'Cj0TEST');
  assert.equal(laterTouch.session.fbclid, 'IwARTEST');
  assert.equal(laterTouch.session.landing_page, '/contact.html?fbclid=IwARTEST');
  assert.equal(laterTouch.session.utm_source, '');
});

test('investor and deal posts include attribution without dropping existing fields', async () => {
  const localStorage = memoryStorage();
  const sessionStorage = memoryStorage();
  const posts = [];
  const fetch = (url, init) => {
    const method = (init && init.method) || 'GET';
    if (method !== 'POST') {
      return Promise.resolve({ ok: true, json: async () => ({ turnstileSiteKey: '' }) });
    }
    posts.push(JSON.parse(init.body));
    return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true }) });
  };

  const form = {
    dataset: {},
    valid: true,
    values: {
      first: 'Pat',
      last: 'Example',
      email: 'investor@example.com',
      phone: '(310) 555-0100',
      accredited: 'Yes',
    },
    multi: { interest: ['SB 684 / SB 1123'] },
    checkValidity() { return this.valid; },
    addEventListener(type, fn) { this.handlers = this.handlers || {}; this.handlers[type] = fn; },
  };
  const investor = createSandbox('assemble.capital', {
    pathname: '/contact.html',
    search: '?utm_source=newsletter&utm_medium=email',
    localStorage,
    sessionStorage,
    querySelector(sel) {
      return sel === 'form.inquiry:not(.deal-form)' ? form : null;
    },
    FormData: function FormData(target) {
      this.get = (key) => target.values[key] ?? null;
      this.getAll = (key) => target.multi[key] || [];
    },
    fetch,
  });
  vm.runInNewContext(leadClientSrc, investor, { filename: 'js/lead.js' });
  vm.runInNewContext(mainSrc, investor, { filename: 'js/main.js' });
  await form.handlers.submit({ preventDefault() {} });
  assert.equal(posts[0].context, 'investor-network');
  assert.equal(posts[0].email, 'investor@example.com');
  assert.equal(posts[0].accredited, 'Yes');
  assert.equal(posts[0].attribution.session.utm_source, 'newsletter');
  assert.equal(posts[0].attribution.first_touch.utm_medium, 'email');

  const status = { textContent: '', classList: { toggle() {} } };
  const button = { disabled: false };
  const dealForm = {
    dataset: {},
    website: { value: '' },
    values: {
      role: 'Owner',
      name: 'Pat Example',
      email: 'pat@example.com',
      phone: '3105550100',
      address: '1 Main St, Los Angeles',
    },
    querySelector(sel) {
      if (sel === '.form-status') return status;
      if (sel === 'button[type="submit"]') return button;
      if (sel === 'input[name="consent"]') return { checked: true };
      if (sel === 'input[type="file"]') return { files: [] };
      return null;
    },
    addEventListener(type, fn) { this.handlers = this.handlers || {}; this.handlers[type] = fn; },
    reset() {},
  };
  const deal = createSandbox('assemble.capital', {
    pathname: '/submit-a-deal.html',
    search: '?utm_source=newsletter&utm_medium=email',
    localStorage,
    sessionStorage,
    querySelector(sel) {
      return sel === 'form.deal-form' ? dealForm : null;
    },
    FormData: function FormData(target) {
      this.get = (key) => target.values[key] ?? '';
    },
    fetch,
  });
  vm.runInNewContext(leadClientSrc, deal, { filename: 'js/lead.js' });
  vm.runInNewContext(dealSrc, deal, { filename: 'js/submit-deal.js' });
  await dealForm.handlers.submit({ preventDefault() {} });
  assert.equal(posts[1].context, 'submit-a-deal');
  assert.equal(posts[1].address, '1 Main St, Los Angeles');
  assert.equal(posts[1].attribution.session.utm_source, 'newsletter');
});

test('llms.txt describes Assemble Capital without offering or performance claims', () => {
  assert.match(llms, /Assemble Capital/);
  assert.match(llms, /Los Angeles residential real estate investment and syndication platform/);
  assert.match(llms, /https:\/\/assemble\.capital\/investors\.html/);
  assert.match(llms, /https:\/\/assemble\.capital\/submit-a-deal\.html/);
  assert.match(llms, /Nothing on it is an offer to sell/);
  assert.doesNotMatch(llms, /\bIRR\b|equity multiple|preferred return|now raising|spots left/i);
  assert.doesNotMatch(llms, /\$[0-9]/);
  assert.doesNotMatch(llms, /Hollywood Estates|The Thornton Group|\bTDG\b/);
});
