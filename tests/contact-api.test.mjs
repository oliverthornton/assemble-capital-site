// Stress tests for api/contact.js. Run: node --test tests/
// A fake Resend server records what would have been emailed.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let fake;
let sent = [];
let resendStatus = 200;
let resendDelay = 0;

before(async () => {
  fake = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      setTimeout(() => {
        sent.push({ auth: req.headers.authorization, body: JSON.parse(raw) });
        res.writeHead(resendStatus, { 'Content-Type': 'application/json' });
        res.end(resendStatus === 200 ? '{"id":"test"}' : '{"message":"boom"}');
      }, resendDelay);
    });
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  process.env.RESEND_API_URL = 'http://127.0.0.1:' + fake.address().port + '/emails';
  process.env.RESEND_API_KEY = 're_test_key';
  delete process.env.CONTACT_TO;
  delete process.env.CONTACT_FROM;
});
after(() => fake.close());

const handler = () => require('../api/contact.js');
let ipCounter = 0;
beforeEach(() => {
  sent = [];
  resendStatus = 200;
  resendDelay = 0;
  process.env.RESEND_API_KEY = 're_test_key';
  handler()._test.hits.clear();
});

function call(body, opts = {}) {
  const req = {
    method: opts.method || 'POST',
    headers: Object.assign({ host: 'assemble.capital', origin: 'https://assemble.capital', 'x-forwarded-for': opts.ip || '10.0.' + (ipCounter++ % 250) + '.1' }, opts.headers || {}),
    body,
  };
  return new Promise((resolve) => {
    const res = {
      statusCode: 200, headers: {},
      setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
      end(b) { resolve({ status: this.statusCode, headers: this.headers, body: b ? JSON.parse(b) : null }); },
    };
    handler()(req, res);
  });
}

const investor = (over = {}) => ({
  form: 'investor', elapsed: 9000, website: '', page: '/contact.html',
  fields: Object.assign({
    first: 'Ada', last: 'Lovelace', email: 'ada@example.com', phone: '310-555-0100',
    accredited: 'Yes', interest: 'SB 684 / SB 1123, Luxury residential', range: 'Prefer to discuss',
    experience: '4 or more', heard: 'Search or this website', referred: '', message: 'Hello\nthere',
  }, over),
});
const deal = (over = {}, files) => ({
  form: 'deal', elapsed: 9000, website: '', page: '/submit-a-deal.html', files,
  fields: Object.assign({
    role: 'Listing agent', name: 'Grace Hopper', company: 'Acme Realty', email: 'grace@example.com',
    phone: '310-555-0101', address: '123 Main St, Los Angeles', asking_price: '', lot_size: '7500',
    zoning: 'R2', property_type: 'Vacant land', occupancy: 'Vacant', deal_status: 'Off-market',
    notes: 'Corner lot', consent: 'yes',
  }, over),
});
const b64 = (n) => Buffer.alloc(n, 7).toString('base64');

test('investor inquiry is emailed with the right envelope', async () => {
  const r = await call(investor());
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true });
  assert.equal(sent.length, 1);
  const m = sent[0].body;
  assert.equal(sent[0].auth, 'Bearer re_test_key');
  assert.deepEqual(m.to, ['info@assemble.capital']);
  assert.equal(m.from, 'Assemble Capital Website <forms@send.assemble.capital>');
  assert.equal(m.reply_to, 'ada@example.com');
  assert.equal(m.subject, 'Investor network: Ada Lovelace');
  assert.match(m.text, /Accredited investor: Yes/);
  assert.match(m.text, /Message:\nHello\nthere/);
  assert.match(m.text, /Referred by: Not specified/);
  assert.equal(r.headers['cache-control'], 'no-store');
});

test('CONTACT_TO and CONTACT_FROM override the defaults', async () => {
  process.env.CONTACT_TO = 'a@assemble.capital, b@assemble.capital';
  process.env.CONTACT_FROM = 'Forms <x@assemble.capital>';
  try {
    await call(investor());
    assert.deepEqual(sent[0].body.to, ['a@assemble.capital', 'b@assemble.capital']);
    assert.equal(sent[0].body.from, 'Forms <x@assemble.capital>');
  } finally {
    delete process.env.CONTACT_TO;
    delete process.env.CONTACT_FROM;
  }
});

test('deal submission with photos attaches them', async () => {
  const r = await call(deal({}, [
    { filename: 'front.jpg', type: 'image/jpeg', content: b64(200000) },
    { filename: 'plans.pdf', type: 'application/pdf', content: b64(50000) },
  ]));
  assert.equal(r.status, 200);
  const m = sent[0].body;
  assert.equal(m.subject, 'Deal submission: 123 Main St, Los Angeles');
  assert.equal(m.attachments.length, 2);
  assert.equal(m.attachments[0].filename, 'front.jpg');
  assert.match(m.text, /Attachments: front.jpg, plans.pdf/);
  assert.match(m.text, /Authorized to share: yes/);
});

test('without RESEND_API_KEY it answers 503 so the page falls back to email', async () => {
  delete process.env.RESEND_API_KEY;
  const r = await call(investor());
  assert.equal(r.status, 503);
  assert.equal(r.body.error, 'not_configured');
  assert.equal(sent.length, 0);
});

test('spam traps accept quietly and send nothing', async () => {
  assert.equal((await call(Object.assign(investor(), { website: 'http://spam.example' }))).status, 200);
  assert.equal((await call(Object.assign(investor(), { elapsed: 800 }))).status, 200);
  assert.equal((await call(Object.assign(investor(), { elapsed: 1499 }))).status, 200);
  assert.equal((await call(Object.assign(investor(), { elapsed: 'soon' }))).status, 200);
  const noElapsed = investor(); delete noElapsed.elapsed;
  assert.equal((await call(noElapsed)).status, 200);
  assert.equal(sent.length, 0);
});

test('wrong method, origin and body shapes are refused', async () => {
  assert.equal((await call(null, { method: 'GET' })).status, 405);
  assert.equal((await call(investor(), { headers: { origin: 'https://evil.example' } })).status, 403);
  assert.equal((await call(investor(), { headers: { origin: 'not a url' } })).status, 403);
  assert.equal((await call('{not json')).status, 400);
  assert.equal((await call('[1,2]')).status, 400);
  assert.equal((await call(null)).status, 400);
  assert.equal((await call(Object.assign(investor(), { form: 'admin' }))).status, 400);
  assert.equal((await call(Object.assign(investor(), { form: '__proto__' }))).status, 400);
  assert.equal((await call(Object.assign(investor(), { form: 'toString' }))).status, 400);
  assert.equal((await call(JSON.stringify(investor()))).status, 200, 'string JSON body is parsed');
  assert.equal(sent.length, 1);
});

test('preview deployments on their own host are allowed', async () => {
  const r = await call(investor(), { headers: { host: 'assemble-capital-git-x.vercel.app', origin: 'https://assemble-capital-git-x.vercel.app' } });
  assert.equal(r.status, 200);
});

test('missing or invalid fields are named', async () => {
  let r = await call(investor({ first: '', phone: '   ', accredited: undefined }));
  assert.equal(r.status, 400);
  assert.deepEqual(r.body.fields.sort(), ['accredited', 'first', 'phone']);
  for (const bad of ['ada', 'ada@', '@x.com', 'a b@x.com', 'ada@x', 'ada@x.c', 'a@x.com\nBcc: v@x.com', '"a"@x.com', 'a@x.com,b@y.com', 'a@x.com>']) {
    r = await call(investor({ email: bad }));
    assert.equal(r.status, 400, bad);
    assert.ok(r.body.fields.includes('email'), bad);
  }
  r = await call(investor({ accredited: 'Definitely' }));
  assert.deepEqual(r.body.fields, ['accredited']);
  r = await call(deal({ consent: '' }));
  assert.deepEqual(r.body.fields, ['consent']);
  r = await call(deal({ role: 'Hacker' }));
  assert.deepEqual(r.body.fields, ['role']);
  assert.equal(sent.length, 0);
});

test('field values cannot inject headers, HTML or extra fields', async () => {
  const r = await call(investor({
    first: 'Eve\r\nBcc: victim@example.com', last: '<script>alert(1)</script>',
    message: '<img src=x onerror=alert(1)> & "quotes"', isAdmin: 'true', __proto__: { polluted: 1 },
  }));
  assert.equal(r.status, 200);
  const m = sent[0].body;
  assert.ok(!/[\r\n]/.test(m.subject), 'subject is one line');
  assert.equal(m.subject, 'Investor network: Eve Bcc: victim@example.com <script>alert(1)</script>');
  assert.ok(!m.html.includes('<script>'), 'html escaped');
  assert.ok(!m.html.includes('<img'), 'html escaped');
  assert.match(m.html, /&lt;img src=x onerror=alert\(1\)&gt; &amp; &quot;quotes&quot;/);
  assert.ok(!m.text.includes('isAdmin'));
  assert.equal(({}).polluted, undefined);
  assert.deepEqual(Object.keys(m).sort(), ['from', 'html', 'reply_to', 'subject', 'text', 'to']);
});

test('non-string field values are dropped, arrays joined, long text capped', async () => {
  const r = await call(investor({
    first: { $gt: '' }, interest: ['SB 684 / SB 1123', 'Open to both'],
    message: 'x'.repeat(20000), referred: 'y'.repeat(1000), phone: 5551234,
  }));
  assert.equal(r.status, 400);
  assert.deepEqual(r.body.fields, ['first']);
  const ok = await call(investor({ interest: ['SB 684 / SB 1123', 'Open to both'], message: 'x'.repeat(20000), referred: 'y'.repeat(1000), phone: 5551234 }));
  assert.equal(ok.status, 200);
  const t = sent[0].body.text;
  assert.match(t, /Strategies of interest: SB 684 \/ SB 1123, Open to both/);
  assert.match(t, /Phone: 5551234/);
  assert.ok(t.includes('x'.repeat(5000)) && !t.includes('x'.repeat(5001)));
  assert.ok(t.includes('y'.repeat(200)) && !t.includes('y'.repeat(201)));
});

test('attachments are checked for count, type, size and encoding', async () => {
  const one = { filename: 'a.jpg', type: 'image/jpeg', content: b64(1000) };
  const err = async (files) => (await call(deal({}, files))).body.error;
  assert.equal(await err(Array(11).fill(one)), 'too_many_files');
  assert.equal(await err([{ ...one, type: 'text/html' }]), 'file_type');
  assert.equal(await err([{ ...one, type: 'application/x-msdownload', filename: 'run.exe' }]), 'file_type');
  assert.equal(await err([{ ...one, content: b64(3 * 1024 * 1024 + 10) }]), 'file_too_large');
  assert.equal(await err([{ ...one, content: b64(2000000) }, { ...one, content: b64(2000000) }]), 'files_too_large');
  assert.equal(await err([{ ...one, content: 'not base64!!' }]), 'files');
  assert.equal(await err([{ filename: 'a.jpg', type: 'image/jpeg' }]), 'files');
  assert.equal(await err('nope'), 'files');
  assert.equal(sent.length, 0);
  // Path tricks in names are neutralised.
  const r = await call(deal({}, [{ ...one, filename: '../../etc/passwd<x>.jpg' }]));
  assert.equal(r.status, 200);
  assert.equal(sent[0].body.attachments[0].filename, '_.._etc_passwd_x_.jpg');
  // Investor form ignores files entirely.
  await call(Object.assign(investor(), { files: [one] }));
  assert.equal(sent[1].body.attachments, undefined);
});

test('Resend errors and outages return 502 and never 200', async () => {
  const quiet = console.error; console.error = () => {};
  try {
    resendStatus = 422;
    assert.equal((await call(investor())).status, 502);
    resendStatus = 500;
    assert.equal((await call(investor())).status, 502);
    const saved = process.env.RESEND_API_URL;
    process.env.RESEND_API_URL = 'http://127.0.0.1:9/emails'; // nothing listens here
    try { assert.equal((await call(investor())).status, 502); } finally { process.env.RESEND_API_URL = saved; }
  } finally { console.error = quiet; }
});

test('a burst from one address is rate limited', async () => {
  const codes = [];
  for (let i = 0; i < 12; i++) codes.push((await call(investor(), { ip: '203.0.113.9' })).status);
  assert.deepEqual(codes.slice(0, 8), Array(8).fill(200));
  assert.deepEqual(codes.slice(8), Array(4).fill(429));
  assert.equal((await call(investor(), { ip: '203.0.113.10' })).status, 200, 'other visitors unaffected');
});

test('200 simultaneous submissions from different visitors all send', async () => {
  resendDelay = 20;
  const results = await Promise.all(Array.from({ length: 200 }, (_, i) =>
    call(investor({ first: 'P' + i }), { ip: '198.51.' + Math.floor(i / 250) + '.' + (i % 250) })));
  assert.ok(results.every((r) => r.status === 200));
  assert.equal(sent.length, 200);
  assert.equal(new Set(sent.map((s) => s.body.subject)).size, 200);
});
