import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const consentSrc = readFileSync(join(root, 'js/consent.js'), 'utf8');
const analyticsSrc = readFileSync(join(root, 'js/analytics.js'), 'utf8');
const contactHtml = readFileSync(join(root, 'contact.html'), 'utf8');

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

function createDom() {
  const listeners = [];
  const nodes = [];
  function el(tag) {
    const node = {
      tagName: String(tag).toUpperCase(),
      nodeName: String(tag).toUpperCase(),
      id: '',
      className: '',
      children: [],
      attrs: {},
      style: {},
      parentNode: null,
      textContent: '',
      href: '',
      type: '',
      classList: {
        add() {},
        remove() {},
      },
      setAttribute(name, value) { this.attrs[name] = String(value); },
      getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null; },
      appendChild(child) {
        child.parentNode = this;
        this.children.push(child);
        if (child.id) nodes.push(child);
        return child;
      },
      removeChild(child) {
        this.children = this.children.filter((node) => node !== child);
        child.parentNode = null;
        return child;
      },
      addEventListener(type, fn) { listeners.push({ type, fn, target: this }); },
      focus() { this.focused = true; },
    };
    return node;
  }
  const body = el('body');
  const documentElement = el('html');
  documentElement.classList = {
    added: [],
    add(name) { this.added.push(name); },
    remove(name) { this.added = this.added.filter((item) => item !== name); },
  };
  const document = {
    body,
    documentElement,
    readyState: 'complete',
    cookie: '',
    createElement: el,
    createTextNode(text) {
      return { nodeName: '#text', textContent: String(text) };
    },
    getElementById(id) {
      const match = (node) => {
        if (!node) return null;
        if (node.id === id) return node;
        for (const child of node.children || []) {
          const found = match(child);
          if (found) return found;
        }
        return null;
      };
      return match(body);
    },
    addEventListener(type, fn) { listeners.push({ type, fn, target: 'document' }); },
    createEvent() {
      return { initEvent() {}, type: '', detail: null };
    },
  };
  return { document, listeners, body };
}

function createSandbox(extras = {}) {
  const { document, listeners, body } = createDom();
  const windowListeners = [];
  const sandbox = {
    window: null,
    document,
    location: { hostname: extras.hostname || 'assemble.capital', pathname: extras.pathname || '/' },
    navigator: extras.navigator || {},
    localStorage: extras.localStorage || memoryStorage(),
    console,
    CustomEvent: function CustomEvent(type, init) {
      this.type = type;
      this.detail = init && init.detail;
    },
    addEventListener(type, fn) { windowListeners.push({ type, fn }); },
    dispatchEvent(event) {
      windowListeners.filter((entry) => entry.type === event.type).forEach((entry) => entry.fn(event));
      return true;
    },
  };
  sandbox.window = sandbox;
  vm.runInNewContext(consentSrc, sandbox, { filename: 'js/consent.js' });
  return { sandbox, document, listeners, body, windowListeners };
}

test('contact form keeps the accredited footnote and adds draft privacy and SMS text', () => {
  assert.match(contactHtml, /Not sure or not accredited\? Still reach out/);
  assert.match(contactHtml, /DRAFT — pending counsel review/);
  assert.match(contactHtml, /We use the name, email, phone number, and other details you submit to respond to your inquiry and to keep you on our contact list/);
  assert.match(contactHtml, /By submitting this form, you agree that Assemble Capital may call or text you at the phone number you provide about your inquiry/);
  assert.match(contactHtml, /href="\/api\/lead"|js\/lead\.js/);
});

test('banner is shown until a choice is stored, then remembered', () => {
  const localStorage = memoryStorage();
  const first = createSandbox({ localStorage });
  assert.ok(first.document.getElementById('cookie-consent'));
  first.sandbox.assembleSetConsent('rejected');
  assert.equal(localStorage.getItem('ac_consent'), 'rejected');
  assert.equal(first.document.getElementById('cookie-consent'), null);

  const later = createSandbox({ localStorage });
  assert.equal(later.document.getElementById('cookie-consent'), null);
  assert.equal(later.sandbox.assembleAnalyticsAllowed(), false);
});

test('accepting consent allows analytics; GPC still blocks it', () => {
  const accepted = createSandbox({ localStorage: memoryStorage({ ac_consent: 'accepted' }) });
  assert.equal(accepted.sandbox.assembleAnalyticsAllowed(), true);

  const gpc = createSandbox({
    localStorage: memoryStorage({ ac_consent: 'accepted' }),
    navigator: { globalPrivacyControl: true },
  });
  assert.equal(gpc.sandbox.assembleAnalyticsAllowed(), false);
  assert.equal(gpc.document.getElementById('cookie-consent'), null);
});

test('analytics stays off until consent is accepted on a production host', () => {
  const localStorage = memoryStorage();
  const scripts = [];
  const windowListeners = [];
  const { document } = createDom();
  document.head = { appendChild(el) { scripts.push(el); return el; } };
  document.querySelector = () => null;
  document.querySelectorAll = () => [];
  document.referrer = '';
  const sandbox = {
    window: null,
    document,
    location: { hostname: 'assemble.capital', pathname: '/', search: '', href: 'https://assemble.capital/' },
    navigator: {},
    localStorage,
    sessionStorage: memoryStorage(),
    console,
    Date,
    Object,
    String,
    Array,
    JSON,
    setTimeout,
    clearTimeout,
    requestIdleCallback: (fn) => fn(),
    addEventListener(type, fn) { windowListeners.push({ type, fn }); },
    dispatchEvent(event) {
      windowListeners.filter((entry) => entry.type === event.type).forEach((entry) => entry.fn(event));
      return true;
    },
    CustomEvent: function CustomEvent(type, init) { this.type = type; this.detail = init && init.detail; },
  };
  sandbox.window = sandbox;
  vm.runInNewContext(consentSrc, sandbox, { filename: 'js/consent.js' });
  vm.runInNewContext(analyticsSrc, sandbox, { filename: 'js/analytics.js' });
  assert.equal(scripts.length, 0);
  assert.equal(sandbox.assembleGaEnabled, false);
  sandbox.assembleSetConsent('accepted');
  assert.equal(localStorage.getItem('ac_consent'), 'accepted');
  assert.equal(sandbox.assembleGaEnabled, true);
  assert.equal(scripts.some((script) => String(script.src).includes('G-676QQYXN22')), true);
});
