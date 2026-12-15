// Submit-a-Deal form → /api/contact, which emails the firm through Resend with the
// photos attached. Photos are resized in the browser first (long edge 2000px, JPEG)
// so a typical set fits under the 3 MB the server accepts (Vercel caps uploads at
// 4.5 MB). If the server isn't set up yet (503) or can't be reached, it falls back to
// a pre-filled email in the visitor's mail app, so no submission is lost.
(function () {
  const CONFIG = {
    ENDPOINT: '/api/contact',
    FALLBACK_EMAIL: 'info@assemble.capital',
    PHONE: '(310) 704-1794',
    MAX_FILES: 10,
    MAX_PICK_BYTES: 10 * 1024 * 1024,   // per file, before resizing
    MAX_SEND_BYTES: 3 * 1024 * 1024,    // all attachments together, after resizing
    // Tried in order until a photo fits its share of what's left.
    STEPS: [[2000, 0.82], [1600, 0.76], [1280, 0.7], [1024, 0.65]],
  };

  const form = document.querySelector('form.deal-form');
  if (!form || form.dataset.gaLeadBound) return;
  form.dataset.gaLeadBound = '1';
  const status = form.querySelector('.form-status');
  const button = form.querySelector('button[type="submit"]');
  const startedAt = Date.now();

  const say = (msg, isError) => {
    status.textContent = msg;
    status.classList.toggle('is-error', Boolean(isError));
  };

  const FIELDS = ['role', 'name', 'company', 'email', 'phone', 'address', 'asking_price',
                  'lot_size', 'zoning', 'property_type', 'occupancy', 'deal_status', 'notes', 'consent'];

  function collect() {
    const d = new FormData(form);
    const row = {};
    FIELDS.forEach((k) => { row[k] = (d.get(k) || '').toString().trim(); });
    return row;
  }

  function validate(row, files) {
    if (!row.role) return 'Please tell us your role.';
    if (!row.name || !row.email || !row.phone || !row.address) return 'Please fill in your name, email, phone, and the property address.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(row.email)) return 'Please check your email address.';
    if (!row.consent) return 'Please confirm you’re authorized to share this property.';
    if (files.length > CONFIG.MAX_FILES) return 'Please attach no more than ' + CONFIG.MAX_FILES + ' files.';
    const big = files.find((f) => f.size > CONFIG.MAX_PICK_BYTES);
    if (big) return big.name + ' is larger than 10 MB.';
    const odd = files.find((f) => !/^(image\/|application\/pdf$)/.test(f.type || ''));
    if (odd) return odd.name + ' isn’t a photo or PDF.';
    return '';
  }

  let leadCounted = false;
  function trackDealLead() {
    if (leadCounted) return;
    leadCounted = true;
    if (window.assembleTrack) window.assembleTrack('generate_lead', { form_name: 'submit_a_deal' });
  }

  function mailtoFallback(row, files) {
    const lines = [
      'Role: ' + row.role, 'Name: ' + row.name, 'Company: ' + row.company,
      'Email: ' + row.email, 'Phone: ' + row.phone, '',
      'Property: ' + row.address, 'Asking price: ' + row.asking_price,
      'Lot size (SF): ' + row.lot_size, 'Zoning: ' + row.zoning,
      'Type: ' + row.property_type, 'Occupancy: ' + row.occupancy, 'Status: ' + row.deal_status,
      '', row.notes,
    ];
    if (files.length) lines.push('', '(Please attach the ' + files.length + ' file(s) to this email before sending.)');
    const subject = encodeURIComponent('Deal submission — ' + row.address);
    trackDealLead();
    window.location.href = 'mailto:' + CONFIG.FALLBACK_EMAIL + '?subject=' + subject + '&body=' + encodeURIComponent(lines.join('\n'));
    say('Your email app should open with the details filled in. Attach any photos, then send.');
  }

  const toBase64 = (blob) => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

  // Shrink a photo to JPEG. Anything the browser can't decode (HEIC in most
  // browsers, PDFs) is sent as it is.
  async function shrink(file, target) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || typeof createImageBitmap !== 'function') return file;
    let best = file;
    for (const [edge, quality] of CONFIG.STEPS) {
      const out = await render(file, edge, quality);
      if (out && out.size < best.size) best = out;
      if (best.size <= target) break;
    }
    return best;
  }

  async function render(file, edge, quality) {
    try {
      const bmp = await createImageBitmap(file);
      const scale = Math.min(1, edge / Math.max(bmp.width, bmp.height));
      const w = Math.round(bmp.width * scale);
      const h = Math.round(bmp.height * scale);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(bmp, 0, 0, w, h);
      if (bmp.close) bmp.close();
      const out = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (!out) return null;
      return new File([out], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
    } catch (e) {
      return null;
    }
  }

  // Returns the attachments that fit, plus the names of any left out.
  async function prepare(files) {
    const sent = [];
    const left = [];
    let total = 0;
    // PDFs and undecodable files can't shrink, so photos share what they leave.
    const fixed = files.filter((f) => !/^image\/(jpeg|png|webp)$/.test(f.type) && f.size <= CONFIG.MAX_SEND_BYTES).reduce((a, f) => a + f.size, 0);
    let photosLeft = files.length - files.filter((f) => !/^image\/(jpeg|png|webp)$/.test(f.type)).length;
    let photoBudget = Math.max(0, CONFIG.MAX_SEND_BYTES - Math.min(fixed, CONFIG.MAX_SEND_BYTES));
    for (const original of files) {
      const isPhoto = /^image\/(jpeg|png|webp)$/.test(original.type);
      const f = isPhoto ? await shrink(original, photosLeft ? photoBudget / photosLeft : 0) : original;
      if (isPhoto) { photosLeft -= 1; photoBudget -= Math.min(f.size, photoBudget); }
      if (total + f.size > CONFIG.MAX_SEND_BYTES) { left.push(original.name); continue; }
      total += f.size;
      sent.push({ filename: f.name, type: f.type, content: await toBase64(f) });
    }
    return { sent, left };
  }

  let inFlight = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (inFlight) return;
    const row = collect();
    const files = Array.from(form.querySelector('input[type="file"]').files || []);
    const problem = validate(row, files);
    if (problem) { say(problem, true); return; }

    // Bots fill the hidden field; quietly accept and drop.
    if (form.website && form.website.value) { say('Thank you. We’ll be in touch.'); return; }

    inFlight = true;
    button.disabled = true;
    say(files.length ? 'Preparing ' + files.length + ' file(s)…' : 'Sending…');
    let res = null;
    let left = [];
    try {
      const prepared = await prepare(files);
      left = prepared.left;
      if (files.length) say('Sending…');
      res = await fetch(CONFIG.ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          form: 'deal', fields: row, files: prepared.sent,
          website: form.website ? form.website.value : '',
          elapsed: Date.now() - startedAt, page: location.pathname,
        }),
      });
    } catch (err) {
      res = null;
    } finally {
      inFlight = false;
      button.disabled = false;
    }

    if (res && res.ok) {
      form.reset();
      trackDealLead();
      say(left.length
        ? 'Thank you. We received your property. ' + left.length + ' file(s) were too large to send here (' + left.join(', ') + '); please email them to ' + CONFIG.FALLBACK_EMAIL + '.'
        : 'Thank you. We received your property and will reply within two business days.');
      return;
    }
    if (!res || res.status === 503 || res.status === 404 || res.status === 405) { mailtoFallback(row, files); return; }
    if (res.status === 429) { say('Too many attempts from this connection. Please wait a few minutes or email ' + CONFIG.FALLBACK_EMAIL + '.', true); return; }
    if (res.status === 400) { say('Something in the form didn’t go through. Please check your details, or email ' + CONFIG.FALLBACK_EMAIL + '.', true); return; }
    say('Something went wrong sending your submission. Please email it to ' + CONFIG.FALLBACK_EMAIL + ' or call ' + CONFIG.PHONE + '.', true);
  });
})();
