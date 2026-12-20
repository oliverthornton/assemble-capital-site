// Submit-a-Deal form → /api/lead (Resend notification).
// File bytes are included only when they fit in the request. Larger files are named
// in the email and the visitor is asked to send them to info@assemble.capital.
(function () {
  var FALLBACK_EMAIL = 'info@assemble.capital';
  var MAX_FILES = 10;
  var MAX_BYTES = 10 * 1024 * 1024;
  var MAX_TOTAL = 2.2 * 1024 * 1024;

  var form = document.querySelector('form.deal-form');
  if (!form || form.dataset.gaLeadBound) return;
  form.dataset.gaLeadBound = '1';
  var status = form.querySelector('.form-status');
  var button = form.querySelector('button[type="submit"]');

  var say = function (msg, isError) {
    status.textContent = msg;
    status.classList.toggle('is-error', Boolean(isError));
  };

  var FIELDS = ['role', 'name', 'company', 'email', 'phone', 'address', 'asking_price',
    'lot_size', 'zoning', 'property_type', 'occupancy', 'deal_status', 'notes'];

  function collect() {
    var d = new FormData(form);
    var row = {};
    FIELDS.forEach(function (k) { row[k] = (d.get(k) || '').toString().trim(); });
    row.consent = form.querySelector('input[name="consent"]').checked ? 'yes' : '';
    return row;
  }

  function validate(row, files) {
    if (!row.role) return 'Please tell us your role.';
    if (!row.name || !row.email || !row.phone || !row.address) return 'Please fill in your name, email, phone, and the property address.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) return 'Please check your email address.';
    if (!form.querySelector('input[name="consent"]').checked) return 'Please confirm you’re authorized to share this property.';
    if (files.length > MAX_FILES) return 'Please attach no more than ' + MAX_FILES + ' files.';
    var big = files.find(function (f) { return f.size > MAX_BYTES; });
    if (big) return big.name + ' is larger than 10 MB.';
    return '';
  }

  function readFile(file) {
    if (!file || typeof file.arrayBuffer !== 'function' || typeof btoa !== 'function') return Promise.resolve('');
    return file.arrayBuffer().then(function (buf) {
      var bytes = new Uint8Array(buf);
      var binary = '';
      var chunk = 0x8000;
      for (var i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
      }
      return btoa(binary);
    });
  }

  function packFiles(files) {
    var names = files.map(function (f) { return { name: f.name }; });
    var total = files.reduce(function (sum, f) { return sum + (f.size || 0); }, 0);
    if (!files.length) return Promise.resolve({ files: [], omitted: false });
    if (total > MAX_TOTAL) return Promise.resolve({ files: names, omitted: true });
    return Promise.all(files.map(readFile)).then(function (contents) {
      var packed = files.map(function (f, i) {
        return contents[i] ? { name: f.name, type: f.type || '', content: contents[i] } : { name: f.name };
      });
      var omitted = packed.some(function (f) { return !f.content; });
      return { files: packed, omitted: omitted };
    }).catch(function () {
      return { files: names, omitted: true };
    });
  }

  function failureMessage(error) {
    if (error === 'verification') return 'Please complete the verification and try again.';
    if (error === 'rate_limit') return 'Please wait a few minutes and try again, or email ' + FALLBACK_EMAIL + '.';
    return 'Something went wrong sending your submission. Please email it to ' + FALLBACK_EMAIL + ' or call (310) 704-1794.';
  }

  var inFlight = false;
  var leadCounted = false;
  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (inFlight) return;
    var row = collect();
    var fileInput = form.querySelector('input[type="file"]');
    var files = Array.from((fileInput && fileInput.files) || []);
    var problem = validate(row, files);
    if (problem) { say(problem, true); return; }

    // Bots fill the hidden field. Quietly accept and drop, and do not count a conversion.
    if (form.website && form.website.value) { say('Thank you. We’ll be in touch.'); return; }

    var lead = window.assembleLead;
    if (!lead || typeof lead.post !== 'function') {
      say(failureMessage('delivery'), true);
      return;
    }

    inFlight = true;
    button.disabled = true;
    say(files.length ? 'Sending your property and ' + files.length + ' file(s)…' : 'Sending…');
    try {
      var packed = await packFiles(files);
      var payload = Object.assign({
        context: 'submit-a-deal',
        page: location.pathname,
        files: packed.files,
      }, row);
      if (typeof window.assembleAttribution === 'function') {
        payload.attribution = window.assembleAttribution();
      }
      var result = await lead.post(payload);
      if (!result || !result.accepted) {
        say(failureMessage(result && result.error), true);
        return;
      }
      form.reset();
      var msg = 'Thank you. We received your property and will reply within two business days.';
      if (packed.omitted) msg += ' Please email the photos or plans to ' + FALLBACK_EMAIL + '. They were too large to include.';
      say(msg);
      if (result.delivered && !leadCounted && window.assembleTrack) {
        leadCounted = true;
        window.assembleTrack('generate_lead', { form_name: 'submit_a_deal' });
      }
    } catch (err) {
      say(failureMessage('delivery'), true);
    } finally {
      inFlight = false;
      button.disabled = false;
    }
  });
})();
