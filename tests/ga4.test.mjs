import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const analyticsSrc = readFileSync(join(root, 'js/analytics.js'), 'utf8');
const mainSrc = readFileSync(join(root, 'js/main.js'), 'utf8');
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

function createSandbox(hostname, extras = {}) {
  const scripts = [];
  const listeners = [];
  const location = {
    hostname,
    pathname: extras.pathname || '/contact.html',
    href: 'https://' + (hostname || 'local') + (extras.pathname || '/contact.html'),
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
    setTimeout,
    clearTimeout,
    requestIdleCallback: extras.requestIdleCallback || ((fn) => fn()),
    addEventListener(type, fn) {
      listeners.push({ type, fn, target: 'window' });
    },
    FormData: extras.FormData,
    fetch: extras.fetch,
    crypto: extras.crypto,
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
    assert.ok(source.indexOf('src="/js/analytics.js"') < source.indexOf('</head>'), rel);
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

function loadInvestor(form, extras = {}) {
  const sandbox = createSandbox('assemble.capital', {
    fetch: extras.fetch,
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
  });
  vm.runInNewContext(mainSrc, sandbox, { filename: 'js/main.js' });
  return sandbox;
}

test('investor generate_lead fires once, only after the form is valid', () => {
  const form = investorForm(false);
  const sandbox = loadInvestor(form);
  assert.equal(events(sandbox).length, 0);

  const before = sandbox.location.href;
  form.handlers.submit({ preventDefault() {} });
  assert.equal(events(sandbox).length, 0);
  assert.equal(sandbox.location.href, before, 'an invalid form does not open a mail draft');

  form.valid = true;
  form.handlers.submit({ preventDefault() {} });
  assert.match(sandbox.location.href, /^mailto:info@assemble\.capital/);
  form.handlers.submit({ preventDefault() {} });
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
      consent: overrides.consent === false ? '' : 'yes',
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
  const source = extras.source || dealSrc;
  vm.runInNewContext(source, sandbox, { filename: 'js/submit-deal.js' });
  return sandbox;
}

test('investor form posts to /api/contact and counts the lead once on success', async () => {
  const calls = [];
  const form = investorForm(true);
  form.reset = () => { form.resetCalled = true; };
  const sandbox = loadInvestor(form, {
    fetch(url, opts) { calls.push({ url, body: JSON.parse(opts.body) }); return Promise.resolve({ ok: true, status: 200 }); },
  });
  const before = sandbox.location.href;
  await form.handlers.submit({ preventDefault() {} });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/contact');
  assert.equal(calls[0].body.form, 'investor');
  assert.equal(calls[0].body.fields.email, 'investor@example.com');
  assert.equal(calls[0].body.fields.interest, 'SB 684 / SB 1123');
  assert.equal(typeof calls[0].body.elapsed, 'number');
  assert.equal(sandbox.location.href, before, 'no mail draft when the server sends it');
  assert.equal(form.resetCalled, true);
  await form.handlers.submit({ preventDefault() {} });
  assert.deepEqual(events(sandbox), [['event', 'generate_lead', { form_name: 'investor_network' }]]);
  assert.equal(JSON.stringify(sandbox.dataLayer).includes('investor@example.com'), false);
});

test('investor form falls back to a mail draft when the server is not set up or unreachable', async () => {
  for (const reply of [() => Promise.resolve({ ok: false, status: 503 }), () => Promise.reject(new TypeError('offline'))]) {
    const form = investorForm(true);
    const sandbox = loadInvestor(form, { fetch: reply });
    await form.handlers.submit({ preventDefault() {} });
    assert.match(sandbox.location.href, /^mailto:info@assemble\.capital/);
    assert.equal(events(sandbox).length, 1);
  }
  const form = investorForm(true);
  const sandbox = loadInvestor(form, { fetch: () => Promise.resolve({ ok: false, status: 502 }) });
  const before = sandbox.location.href;
  await form.handlers.submit({ preventDefault() {} });
  assert.equal(sandbox.location.href, before, 'a send failure does not pretend to succeed');
  assert.equal(events(sandbox).length, 0);
});

test('deal form falls back to a mail draft when the server is not set up', async () => {
  const form = dealForm();
  const sandbox = loadDeal(form, { fetch: () => Promise.resolve({ ok: false, status: 503 }) });
  const before = sandbox.location.href;

  form.values.name = '';
  await form.handlers.submit({ preventDefault() {} });
  assert.equal(events(sandbox).length, 0);
  assert.equal(sandbox.location.href, before);
  assert.match(form.status.textContent, /name, email, phone/);

  form.values.name = 'Pat Example';
  form.values.consent = '';
  await form.handlers.submit({ preventDefault() {} });
  assert.match(form.status.textContent, /authorized/);
  form.values.consent = 'yes';

  form.website.value = 'https://spam.test';
  await form.handlers.submit({ preventDefault() {} });
  assert.equal(events(sandbox).length, 0);
  assert.equal(sandbox.location.href, before);

  form.website.value = '';
  await form.handlers.submit({ preventDefault() {} });
  await form.handlers.submit({ preventDefault() {} });
  assert.deepEqual(events(sandbox), [['event', 'generate_lead', { form_name: 'submit_a_deal' }]]);
  assert.match(sandbox.location.href, /^mailto:info@assemble\.capital/);
  const encoded = JSON.stringify(pushed(sandbox.dataLayer));
  for (const secret of ['pat@example.com', '3105550100', '1 Main St', '2,980,000', 'Tenant lease', 'Owner', 'Example Co']) {
    assert.equal(encoded.includes(secret), false, secret);
  }
});

test('deal form sends once, counts the lead after success and not when sending fails', async () => {
  let calls = 0;
  let body;
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  const form = dealForm();
  const sandbox = loadDeal(form, {
    fetch(url, opts) { calls += 1; body = JSON.parse(opts.body); return pending; },
  });
  const first = form.handlers.submit({ preventDefault() {} });
  const second = form.handlers.submit({ preventDefault() {} });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls, 1, 'a double click sends once');
  assert.equal(form.button.disabled, true);
  assert.equal(body.form, 'deal');
  assert.equal(body.fields.address, '1 Main St, Los Angeles');
  assert.deepEqual(body.files, []);
  release({ ok: true, status: 200 });
  await first;
  await second;
  assert.equal(form.resetCalled, true);
  assert.equal(form.button.disabled, false);
  assert.match(form.status.textContent, /received your property/);
  assert.deepEqual(events(sandbox), [['event', 'generate_lead', { form_name: 'submit_a_deal' }]]);

  for (const [status, text] of [[502, /Something went wrong/], [400, /didn’t go through/], [429, /Too many attempts/]]) {
    const failed = dealForm();
    const failure = loadDeal(failed, { fetch: () => Promise.resolve({ ok: false, status }) });
    const before = failure.location.href;
    await failed.handlers.submit({ preventDefault() {} });
    assert.equal(events(failure).length, 0, String(status));
    assert.equal(failed.resetCalled, false);
    assert.equal(failed.button.disabled, false);
    assert.equal(failure.location.href, before);
    assert.match(failed.status.textContent, text);
  }
});
