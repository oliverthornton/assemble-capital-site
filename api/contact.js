// POST /api/contact — receives the investor-network and submit-a-deal forms and
// emails them to the firm through Resend (https://resend.com).
//
// Environment variables (set in Vercel → Project → Settings → Environment Variables):
//   RESEND_API_KEY  required. Until it is set this returns 503 and the page falls
//                   back to opening a pre-filled email, exactly as before.
//   CONTACT_TO      optional, default info@assemble.capital (comma-separate for several)
//   CONTACT_FROM    optional, default "Assemble Capital Website <forms@send.assemble.capital>".
//                   Its domain must be verified in Resend (send.assemble.capital is).
//
// Never trusts the browser: every field is allow-listed, trimmed, length-capped and
// HTML-escaped; the visitor's address is only used as reply_to after validation.

const DEFAULT_TO = 'info@assemble.capital';
const DEFAULT_FROM = 'Assemble Capital Website <forms@send.assemble.capital>';

const EMAIL_RE = /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\]{2,}$/;
const SHORT = 200;
const LONG = 5000;
const MAX_FILES = 10;
const MAX_FILE_BYTES = 3 * 1024 * 1024;   // after decoding
const MAX_TOTAL_BYTES = 3 * 1024 * 1024;  // Vercel caps request bodies at 4.5 MB
const FILE_TYPES = /^(image\/(jpeg|png|webp|gif|heic|heif)|application\/pdf)$/;
const MIN_FILL_MS = 1500;

const FORMS = {
  investor: {
    label: 'Investor network',
    required: ['first', 'last', 'email', 'phone', 'accredited'],
    fields: [
      ['first', 'First name'], ['last', 'Last name'], ['email', 'Email'], ['phone', 'Phone'],
      ['accredited', 'Accredited investor'], ['interest', 'Strategies of interest'],
      ['range', 'Typical investment size'], ['experience', 'Private real estate experience'],
      ['heard', 'How they heard about us'], ['referred', 'Referred by'], ['message', 'Message'],
    ],
    choices: { accredited: ['Yes', 'No', 'Not sure'] },
    long: ['message'],
    subject: (f) => 'Investor network: ' + f.first + ' ' + f.last,
    files: false,
  },
  deal: {
    label: 'Deal submission',
    required: ['role', 'name', 'email', 'phone', 'address', 'consent'],
    fields: [
      ['role', 'Role'], ['name', 'Name'], ['company', 'Brokerage / company'], ['email', 'Email'],
      ['phone', 'Phone'], ['address', 'Property address'], ['asking_price', 'Asking price'],
      ['lot_size', 'Lot size (SF)'], ['zoning', 'Zoning'], ['property_type', 'Property type'],
      ['occupancy', 'Occupancy'], ['deal_status', 'Status'], ['notes', 'Notes'],
      ['consent', 'Authorized to share'],
    ],
    choices: {
      role: ['Listing agent', "Buyer's agent", 'Wholesaler', 'Owner', 'Other'],
      consent: ['yes'],
    },
    long: ['notes'],
    subject: (f) => 'Deal submission: ' + f.address,
    files: true,
  },
};

// Best-effort burst limit per warm instance; Vercel's firewall is the real backstop.
const hits = new Map();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 8;
function limited(ip, now) {
  const recent = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > MAX_PER_WINDOW;
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const oneLine = (s) => s.replace(/[\r\n\t\u2028\u2029]+/g, ' ').replace(/\s{2,}/g, ' ').trim();

function clean(raw, key, isLong) {
  let v = Array.isArray(raw) ? raw.map((x) => String(x == null ? '' : x)).join(', ') : raw;
  if (v == null || typeof v === 'object') return '';
  v = String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
  v = isLong ? v.replace(/\r\n?/g, '\n').trim() : oneLine(v);
  return v.slice(0, isLong ? LONG : SHORT);
}

function send(res, code, body) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // non-browser clients; still subject to validation and limits
  try {
    const host = new URL(origin).host;
    return host === req.headers.host || host === 'assemble.capital' || host === 'www.assemble.capital';
  } catch (e) {
    return false;
  }
}

function readFiles(list) {
  if (list == null) return { files: [] };
  if (!Array.isArray(list)) return { error: 'files' };
  if (list.length > MAX_FILES) return { error: 'too_many_files' };
  const files = [];
  let total = 0;
  for (const f of list) {
    if (!f || typeof f.content !== 'string' || typeof f.filename !== 'string') return { error: 'files' };
    const type = String(f.type || '').toLowerCase();
    if (!FILE_TYPES.test(type)) return { error: 'file_type' };
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(f.content)) return { error: 'files' };
    const bytes = Math.floor((f.content.length * 3) / 4);
    if (bytes > MAX_FILE_BYTES) return { error: 'file_too_large' };
    total += bytes;
    if (total > MAX_TOTAL_BYTES) return { error: 'files_too_large' };
    const name = f.filename.replace(/[^\w.\- ]+/g, '_').replace(/^\.+/, '').slice(-80) || 'attachment';
    files.push({ filename: name, content: f.content, content_type: type });
  }
  return { files };
}

function render(def, f, meta, fileNames) {
  const rows = def.fields
    .filter(([k]) => k !== 'consent' || f[k])
    .map(([k, label]) => [label, f[k] || (def.long.includes(k) ? '' : 'Not specified')])
    .filter(([, v]) => v !== '');
  const text = rows.map(([l, v]) => (v.includes('\n') ? l + ':\n' + v : l + ': ' + v)).join('\n') +
    (fileNames.length ? '\n\nAttachments: ' + fileNames.join(', ') : '') +
    '\n\nSent from ' + meta.page + ' on ' + meta.when + '. Reply to this email to answer ' + f.email + '.';
  const html = '<table style="font:14px/1.5 -apple-system,Segoe UI,Arial,sans-serif;border-collapse:collapse">' +
    rows.map(([l, v]) => '<tr><th style="text-align:left;vertical-align:top;padding:4px 16px 4px 0;color:#555;font-weight:600">' +
      esc(l) + '</th><td style="padding:4px 0;white-space:pre-wrap">' + esc(v) + '</td></tr>').join('') +
    (fileNames.length ? '<tr><th style="text-align:left;padding:4px 16px 4px 0;color:#555">Attachments</th><td>' + esc(fileNames.join(', ')) + '</td></tr>' : '') +
    '</table><p style="font:12px -apple-system,Arial,sans-serif;color:#888">Sent from ' + esc(meta.page) +
    ' on ' + esc(meta.when) + '. Reply to this email to answer ' + esc(f.email) + '.</p>';
  return { text, html };
}

module.exports = async function handler(req, res) {
  if (req.method === 'OPTIONS') { res.setHeader('Allow', 'POST'); res.statusCode = 204; return res.end(); }
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return send(res, 405, { ok: false, error: 'method' }); }
  if (!sameOrigin(req)) return send(res, 403, { ok: false, error: 'origin' });

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { return send(res, 400, { ok: false, error: 'json' }); }
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { ok: false, error: 'json' });

  const def = Object.prototype.hasOwnProperty.call(FORMS, body.form) ? FORMS[body.form] : null;
  if (!def) return send(res, 400, { ok: false, error: 'form' });

  // Bots: hidden field filled, or the whole form completed impossibly fast. Accept and drop.
  const elapsed = Number(body.elapsed);
  if ((body.website && String(body.website).trim()) || !(elapsed >= MIN_FILL_MS)) {
    return send(res, 200, { ok: true });
  }

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  if (limited(ip, Date.now())) return send(res, 429, { ok: false, error: 'rate' });

  const fields = body.fields && typeof body.fields === 'object' ? body.fields : {};
  const f = {};
  def.fields.forEach(([k]) => { f[k] = clean(fields[k], k, def.long.includes(k)); });

  const missing = def.required.filter((k) => !f[k]);
  if (f.email && !EMAIL_RE.test(f.email)) missing.push('email');
  Object.entries(def.choices).forEach(([k, allowed]) => { if (f[k] && !allowed.includes(f[k])) missing.push(k); });
  if (missing.length) return send(res, 400, { ok: false, error: 'invalid', fields: Array.from(new Set(missing)) });

  let files = [];
  if (def.files) {
    const r = readFiles(body.files);
    if (r.error) return send(res, 400, { ok: false, error: r.error });
    files = r.files;
  }

  const key = process.env.RESEND_API_KEY;
  if (!key) return send(res, 503, { ok: false, error: 'not_configured' });

  const page = clean(body.page, 'page', false).slice(0, 120) || '(unknown page)';
  const when = new Date().toLocaleString('en-US', { timeZone: 'America/Los_Angeles', dateStyle: 'medium', timeStyle: 'short' }) + ' PT';
  const { text, html } = render(def, f, { page, when }, files.map((x) => x.filename));

  const payload = {
    from: process.env.CONTACT_FROM || DEFAULT_FROM,
    to: (process.env.CONTACT_TO || DEFAULT_TO).split(',').map((s) => s.trim()).filter(Boolean),
    reply_to: f.email,
    subject: oneLine(def.subject(f)).slice(0, 150),
    text,
    html,
  };
  if (files.length) payload.attachments = files.map((x) => ({ filename: x.filename, content: x.content, content_type: x.content_type }));

  try {
    const r = await fetch(process.env.RESEND_API_URL || 'https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) {
      const detail = await r.text().catch(() => '');
      console.error('resend_failed', r.status, detail.slice(0, 500));
      return send(res, 502, { ok: false, error: 'send_failed' });
    }
    return send(res, 200, { ok: true });
  } catch (e) {
    console.error('resend_error', e && e.name, e && e.message);
    return send(res, 502, { ok: false, error: 'send_failed' });
  }
};

module.exports._test = { FORMS, hits };
