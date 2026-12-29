import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const analyticsSrc = readFileSync(join(root, 'js/analytics.js'), 'utf8');
const mainSrc = readFileSync(join(root, 'js/main.js'), 'utf8');
const leadClientSrc = readFileSync(join(root, 'js/lead.js'), 'utf8');
const dealSrc = readFileSync(join(root, 'js/submit-deal.js'), 'utf8');
const MEASUREMENT_ID = 'G-676QQYXN22';
const GTAG_SRC = 'https://www.googletagmanager.com/gtag/js?id=' + MEASUREMENT_ID;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === '.git' || name === 'node_modules') continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

function pushed(dataLayer) {
  return Array.from(dataLayer || [], (args) => Array.prototype.slice.call(args));
}

function events(sandbox) {
  // Params are created inside the page sandbox, so compare a structured clone
  // in this realm instead of deep-equating across the two.
  return JSON.parse(JSON.stringify(
    pushed(sandbox.dataLayer).filter((row) => row[0] === 'event')
  ));
}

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
      if (String(sel).includes('googletagmanager.com/gtag/js')) return null;
      return extras.querySelector ? extras.querySelector(sel) : null;
    },
    querySelectorAll() {
      return [];
    },
    addEventListener(type, fn) {
      listeners.push({ type, fn });
    },
    body: {},
    readyState: extras.readyState || 'complete',
    documentElement: { classList: { add() {} } },
    referrer: extras.referrer || '',
  };
  const sandbox = {
    window: null,
    document,
    location,
    console,
    Date: extras.Date || Date,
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
    requestIdleCallback: extras.requestIdleCallback || ((fn) => fn()),
    addEventListener(type, fn) {
      listeners.push({ type, fn, target: 'window' });
    },
    FormData: extras.FormData,
    fetch: extras.fetch,
    crypto: extras.crypto,
    navigator: extras.navigator || {},
    localStorage: extras.localStorage || memoryStorage({ ac_consent: extras.consent === undefined ? 'accepted' : extras.consent }),
    sessionStorage: extras.sessionStorage,
    CustomEvent: extras.CustomEvent || function CustomEvent(type, init) {
      this.type = type;
      this.detail = init && init.detail;
    },
    scripts,
    listeners,
  };
  sandbox.window = sandbox;
  vm.runInNewContext(analyticsSrc, sandbox, { filename: 'js/analytics.js' });
  return sandbox;
}

function click(sandbox, href, child = false) {
  const listener = sandbox.listeners.find((entry) => entry.type === 'click');
  const anchor = {
    nodeName: 'A',
    parentNode: sandbox.document,
    getAttribute(name) {
      return name === 'href' ? href : null;
    },
  };
  const target = child
    ? { nodeName: 'SPAN', parentNode: anchor }
    : anchor;
  listener.fn({ target });
}

test('public pages load the shared loader once and do not inline gtag', () => {
  const html = walk(root).filter((path) => path.endsWith('.html'));
  assert.ok(html.length > 100);
  for (const path of html) {
    const rel = relative(root, path).replaceAll('\\', '/');
    const source = readFileSync(path, 'utf8');
    const skipped = rel.startsWith('email-signatures/') || rel.startsWith('blog/drafts/');
    const loaders = source.split('src="/js/analytics.js"').length - 1;
    if (skipped) {
      assert.equal(loaders, 0, rel);
      assert.equal(source.includes('googletagmanager.com'), false, rel);
      continue;
    }
    assert.equal(loaders, 1, rel);
    assert.equal(source.includes('googletagmanager.com'), false, rel);
    assert.equal(source.includes(MEASUREMENT_ID), false, rel);
    assert.equal(source.split('src="/js/consent.js"').length - 1, 1, rel);
    assert.ok(source.indexOf('src="/js/consent.js"') < source.indexOf('src="/js/analytics.js"'), rel);
    assert.ok(source.indexOf('src="/js/analytics.js"') < source.indexOf('</head>'), rel);
    if (source.includes('class="legal-links"')) {
      assert.match(source, /data-cookie-optout/, rel);
      assert.match(source, /Do Not Sell or Share My Personal Information/, rel);
    }
  }
});

test('the measurement ID is documented in the loader and nowhere else in HTML', () => {
  assert.match(analyticsSrc, /Production measurement ID: G-676QQYXN22/);
  assert.match(analyticsSrc, /assemble\.capital/);
  assert.match(analyticsSrc, /www\.assemble\.capital/);
  assert.doesNotMatch(mainSrc, /gtag\s*\(/);
  assert.doesNotMatch(dealSrc, /gtag\s*\(/);
  assert.doesNotMatch(dealSrc, /['"]deal_submission['"]/);
});

test('gtag.js is not requested on production hosts before analytics consent', () => {
  for (const consent of ['', 'rejected']) {
    const sandbox = createSandbox('assemble.capital', { consent });
    assert.equal(sandbox.scripts.length, 0, consent || 'unset');
    assert.equal(sandbox.gtag, undefined, consent || 'unset');
    assert.equal(sandbox.assembleGaEnabled, false, consent || 'unset');
  }
});

test('gtag.js is not requested off the production hosts', () => {
  const blocked = [
    'localhost',
    '127.0.0.1',
    '',
    'assemble-capital.vercel.app',
    'assemble-capital-git-ga4-oliver.vercel.app',
    'assemble.capital.evil.com',
    'preview.assemble.capital',
    'www.assemble.capital.cdn.cloudflare.net',
  ];
  for (const host of blocked) {
    const sandbox = createSandbox(host);
    assert.equal(sandbox.scripts.length, 0, host);
    assert.equal(sandbox.gtag, undefined, host);
    assert.equal(sandbox.assembleGaEnabled, false, host);
    sandbox.assembleTrack('generate_lead', { form_name: 'investor_network', email: 'a@b.co' });
    click(sandbox, 'tel:+13107041794');
    click(sandbox, 'mailto:info@assemble.capital');
    assert.equal(sandbox.dataLayer, undefined, host);
  }
});

test('production hosts load gtag.js exactly once', () => {
  for (const host of ['assemble.capital', 'www.assemble.capital', 'ASSEMBLE.CAPITAL', 'assemble.capital.']) {
    const sandbox = createSandbox(host);
    assert.equal(sandbox.assembleGaEnabled, true, host);
    assert.equal(sandbox.scripts.length, 1, host);
    assert.equal(sandbox.scripts[0].src, GTAG_SRC, host);
    assert.equal(sandbox.scripts[0].async, true, host);
    const configs = pushed(sandbox.dataLayer).filter((row) => row[0] === 'config');
    assert.deepEqual(configs, [['config', MEASUREMENT_ID]], host);
    const consentRows = pushed(sandbox.dataLayer).filter((row) => row[0] === 'consent');
    assert.equal(consentRows[0][1], 'default', host);
    assert.equal(consentRows[0][2].analytics_storage, 'denied', host);
    assert.equal(consentRows[1][1], 'update', host);
    assert.equal(consentRows[1][2].analytics_storage, 'granted', host);
    vm.runInNewContext(analyticsSrc, sandbox, { filename: 'js/analytics.js' });
    assert.equal(sandbox.scripts.length, 1, host + ' second init');
    assert.equal(pushed(sandbox.dataLayer).filter((row) => row[0] === 'config').length, 1, host);
  }
});

test('gtag.js waits for window load and idle time', () => {
  const idle = [];
  const sandbox = createSandbox('assemble.capital', {
    readyState: 'loading',
    requestIdleCallback: (fn) => idle.push(fn),
  });
  assert.equal(sandbox.scripts.length, 0, 'not requested while the page loads');
  assert.deepEqual(
    pushed(sandbox.dataLayer).filter((row) => row[0] === 'config'),
    [['config', MEASUREMENT_ID]],
    'config is queued before the library arrives'
  );
  const load = sandbox.listeners.find((entry) => entry.type === 'load' && entry.target === 'window');
  assert.ok(load, 'a window load listener is registered');
  load.fn();
  assert.equal(sandbox.scripts.length, 0, 'not requested until idle');
  idle.forEach((fn) => fn());
  assert.equal(sandbox.scripts.length, 1);
  assert.equal(sandbox.scripts[0].src, GTAG_SRC);
});

test('click events fire once per activation and carry no phone or email', () => {
  const sandbox = createSandbox('assemble.capital');
  click(sandbox, 'tel:+13107041794', true);
  click(sandbox, 'mailto:oliver@assemble.capital');
  click(sandbox, 'mailto:oliver@assemble.capital');
  click(sandbox, '/contact.html');
  const names = events(sandbox).map((row) => row[1]);
  assert.deepEqual(names, ['click_to_call', 'click_to_email', 'click_to_email']);
  const encoded = JSON.stringify(events(sandbox));
  assert.equal(encoded.includes('310'), false);
  assert.equal(encoded.includes('oliver@'), false);
  assert.equal(encoded.includes('mailto:'), false);
  assert.equal(encoded.includes('tel:'), false);
});

test('assembleTrack drops contact fields and sensitive values', () => {
  const sandbox = createSandbox('www.assemble.capital');
  sandbox.assembleTrack('generate_lead', {
    form_name: 'investor_network',
    email: 'investor@example.com',
    phone: '3105550100',
    name: 'Pat Example',
    message: 'I want to invest $250,000',
    accredited: 'Yes',
    range: '$250,000 – $500,000',
    role: 'Owner',
    note: 'call 310-704-1794',
  });
  assert.deepEqual(events(sandbox), [[
    'event',
    'generate_lead',
    { form_name: 'investor_network' },
  ]]);
});

function investorForm(valid) {
  const form = {
    dataset: {},
    valid,
    values: {
      first: 'Pat',
      last: 'Example',
      email: 'investor@example.com',
      phone: '(310) 555-0100',
      accredited: 'Yes',
      range: '$250,000 – $500,000',
      message: 'Looking at the Culver City offering',
    },
    multi: { interest: ['SB 684 / SB 1123'] },
    checkValidity() { return this.valid; },
    addEventListener(type, fn) { this.handlers = this.handlers || {}; this.handlers[type] = fn; },
  };
  return form;
}

function configFetch(onPost) {
  return function (url, init) {
    const method = (init && init.method) || 'GET';
    if (method !== 'POST') {
      return Promise.resolve({ ok: true, json: async () => ({ turnstileSiteKey: '' }) });
    }
    return onPost(url, init);
  };
}

function loadInvestor(form, extras = {}) {
  const posts = [];
  const sandbox = createSandbox('assemble.capital', {
    querySelector(sel) {
      return sel === 'form.inquiry:not(.deal-form)' ? form : null;
    },
    FormData: function FormData(target) {
      this.get = (key) => {
        const value = target.values[key];
        return value == null || value === '' ? null : value;
      };
      this.getAll = (key) => target.multi[key] || [];
    },
    fetch: extras.fetch || configFetch((url, init) => {
      posts.push(JSON.parse(init.body));
      return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true }) });
    }),
  });
  sandbox.posts = posts;
  vm.runInNewContext(leadClientSrc, sandbox, { filename: 'js/lead.js' });
  vm.runInNewContext(mainSrc, sandbox, { filename: 'js/main.js' });
  return sandbox;
}

test('investor generate_lead fires once, only after the form is valid and delivered', async () => {
  const form = investorForm(false);
  const sandbox = loadInvestor(form);
  assert.equal(events(sandbox).length, 0);

  const before = sandbox.location.href;
  await form.handlers.submit({ preventDefault() {} });
  assert.equal(events(sandbox).length, 0);
  assert.equal(sandbox.location.href, before, 'an invalid form does not navigate away');
  assert.equal(sandbox.posts.length, 0);

  form.valid = true;
  await form.handlers.submit({ preventDefault() {} });
  await form.handlers.submit({ preventDefault() {} });
  assert.equal(sandbox.location.href, before);
  assert.equal(sandbox.posts.length, 2);
  assert.equal(sandbox.posts[0].context, 'investor-network');
  assert.equal(sandbox.posts[0].accredited, 'Yes');
  assert.equal(sandbox.posts[0].range, form.values.range);
  assert.equal(sandbox.posts[0].email, 'investor@example.com');
  assert.deepEqual(events(sandbox), [[
    'event',
    'generate_lead',
    { form_name: 'investor_network' },
  ]]);
  const encoded = JSON.stringify(sandbox.dataLayer);
  assert.equal(encoded.includes('investor@example.com'), false);
  assert.equal(encoded.includes('555-0100'), false);
  assert.equal(encoded.includes('Culver'), false);
  assert.equal(encoded.includes('250,000'), false);
  assert.equal(encoded.includes('Yes'), false);
});

function dealForm(overrides = {}) {
  const status = { textContent: '', classList: { toggle() {} } };
  const button = { disabled: false };
  const consent = { checked: overrides.consent !== false };
  const fileInput = { files: overrides.files || [] };
  const form = {
    dataset: {},
    website: { value: overrides.website || '' },
    values: {
      role: 'Owner',
      name: 'Pat Example',
      company: 'Example Co',
      email: 'pat@example.com',
      phone: '3105550100',
      address: '1 Main St, Los Angeles',
      asking_price: '$2,980,000',
      lot_size: '6000',
      zoning: 'R2',
      property_type: 'Single-family home',
      occupancy: 'Vacant',
      deal_status: 'Off-market',
      notes: 'Tenant lease ends in June',
      ...overrides.values,
    },
    status,
    button,
    resetCalled: false,
    querySelector(sel) {
      if (sel === '.form-status') return status;
      if (sel === 'button[type="submit"]') return button;
      if (sel === 'input[name="consent"]') return consent;
      if (sel === 'input[type="file"]') return fileInput;
      return null;
    },
    addEventListener(type, fn) { this.handlers = this.handlers || {}; this.handlers[type] = fn; },
    reset() { this.resetCalled = true; },
  };
  return form;
}

function loadDeal(form, extras = {}) {
  let extra = 0;
  const NativeDate = Date;
  class Clock extends NativeDate {
    static now() { return NativeDate.now() + extra; }
  }
  const sandbox = createSandbox('assemble.capital', {
    Date: Clock,
    pathname: '/submit-a-deal.html',
    querySelector(sel) {
      return sel === 'form.deal-form' ? form : null;
    },
    FormData: function FormData(target) {
      this.get = (key) => target.values[key] ?? '';
    },
    fetch: extras.fetch,
    crypto: extras.crypto || { randomUUID: () => 'deal-id' },
  });
  sandbox.advance = (ms) => { extra = ms; };
  vm.runInNewContext(leadClientSrc, sandbox, { filename: 'js/lead.js' });
  vm.runInNewContext(dealSrc, sandbox, { filename: 'js/submit-deal.js' });
  return sandbox;
}

test('deal generate_lead fires once on a delivered submit and not on validation or honeypot', async () => {
  const posts = [];
  const form = dealForm();
  const sandbox = loadDeal(form, {
    fetch: configFetch((url, init) => {
      posts.push(JSON.parse(init.body));
      return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true }) });
    }),
  });
  const before = sandbox.location.href;

  form.values.name = '';
  sandbox.advance(5000);
  await form.handlers.submit({ preventDefault() {} });
  assert.equal(events(sandbox).length, 0);
  assert.equal(sandbox.location.href, before);
  assert.match(form.status.textContent, /name, email, phone/);

  form.values.name = 'Pat Example';
  form.website.value = 'https://spam.test';
  await form.handlers.submit({ preventDefault() {} });
  assert.equal(events(sandbox).length, 0);
  assert.equal(sandbox.location.href, before);

  form.website.value = '';
  sandbox.advance(5000);
  await form.handlers.submit({ preventDefault() {} });
  await form.handlers.submit({ preventDefault() {} });
  assert.deepEqual(events(sandbox), [[
    'event',
    'generate_lead',
    { form_name: 'submit_a_deal' },
  ]]);
  assert.equal(sandbox.location.href, before);
  assert.equal(posts.length, 2);
  assert.equal(posts[0].context, 'submit-a-deal');
  assert.equal(posts[0].consent, 'yes');
  assert.equal(posts[0].address, '1 Main St, Los Angeles');
  const encoded = JSON.stringify(pushed(sandbox.dataLayer));
  for (const secret of ['pat@example.com', '3105550100', '1 Main St', '2,980,000', 'Tenant lease', 'Owner', 'Example Co']) {
    assert.equal(encoded.includes(secret), false, secret);
  }
});

test('deal generate_lead fires once after a delivered post and not when delivery fails', async () => {
  let posts = 0;
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  const form = dealForm();
  const sandbox = loadDeal(form, {
    fetch: configFetch(() => {
      posts += 1;
      return pending;
    }),
  });
  sandbox.advance(5000);
  const first = form.handlers.submit({ preventDefault() {} });
  const second = form.handlers.submit({ preventDefault() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(posts, 1);
  assert.equal(form.button.disabled, true);
  release({ ok: true, status: 200, json: async () => ({ ok: true }) });
  await first;
  await second;
  assert.equal(form.resetCalled, true);
  assert.deepEqual(events(sandbox), [[
    'event',
    'generate_lead',
    { form_name: 'submit_a_deal' },
  ]]);
  assert.equal(JSON.stringify(pushed(sandbox.dataLayer)).includes('pat@example.com'), false);

  const failed = dealForm();
  const failure = loadDeal(failed, {
    fetch: configFetch(() => Promise.resolve({ ok: false, status: 503 })),
  });
  failure.advance(5000);
  await failed.handlers.submit({ preventDefault() {} });
  assert.equal(events(failure).length, 0);
  assert.equal(failed.resetCalled, false);
  assert.equal(failed.button.disabled, false);
  assert.match(failed.status.textContent, /Something went wrong/);
  assert.doesNotMatch(failed.status.textContent, /Thank you/);
});
