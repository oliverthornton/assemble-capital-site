// Shared lead submit helper. GET /api/lead reads the public Turnstile site key.
// The widget stays off when that key is empty, so the forms still submit.
(function () {
  var ACTION = 'lead';
  var siteKey = '';
  var token = '';
  var required = false;
  var widgetId = null;
  var ready = null;

  function load() {
    if (typeof fetch !== 'function') return Promise.resolve();
    return fetch('/api/lead', { headers: { accept: 'application/json' } }).then(function (res) {
      if (!res || !res.ok || typeof res.json !== 'function') return null;
      return res.json();
    }).then(function (data) {
      var key = String((data && data.turnstileSiteKey) || '').trim();
      if (!key) return;
      siteKey = key;
      required = true;
      return injectScript().then(mountAll);
    }).catch(function () {
      required = false;
    });
  }

  function ensureReady() {
    if (!ready) ready = load();
    return ready;
  }

  function injectScript() {
    return new Promise(function (resolve) {
      if (window.turnstile) { resolve(); return; }
      var script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.onload = function () { resolve(); };
      script.onerror = function () { resolve(); };
      (document.head || document.documentElement).appendChild(script);
    });
  }

  function mount(el) {
    if (!window.turnstile || !el || el.getAttribute('data-turnstile-mounted')) return;
    el.setAttribute('data-turnstile-mounted', '1');
    widgetId = window.turnstile.render(el, {
      sitekey: siteKey,
      action: ACTION,
      callback: function (next) { token = next; },
      'expired-callback': function () { token = ''; },
      'error-callback': function () { token = ''; },
    });
  }

  function mountAll() {
    if (!document.querySelectorAll) return;
    Array.prototype.forEach.call(document.querySelectorAll('[data-turnstile]'), mount);
  }

  function clearToken() {
    token = '';
    if (widgetId != null && window.turnstile && typeof window.turnstile.reset === 'function') {
      try { window.turnstile.reset(widgetId); } catch (e) { /* widget can expire on its own */ }
    }
  }

  function post(payload) {
    return ensureReady().then(function () {
      if (required && !token) return { accepted: false, delivered: false, error: 'verification' };
      var body = {};
      if (payload) {
        for (var key in payload) {
          if (Object.prototype.hasOwnProperty.call(payload, key)) body[key] = payload[key];
        }
      }
      if (token) body.turnstileToken = token;
      return fetch('/api/lead', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(body),
      }).then(function (res) {
        return Promise.resolve(res && typeof res.json === 'function' ? res.json() : null).then(function (data) {
          return { res: res, data: data };
        }, function () {
          return { res: res, data: null };
        });
      }).then(function (result) {
        clearToken();
        var res = result.res;
        var data = result.data;
        if (!res || !res.ok || !data || data.ok !== true) {
          return { accepted: false, delivered: false, error: (data && data.error) || 'delivery' };
        }
        return { accepted: true, delivered: !data.ignored, error: '' };
      });
    });
  }

  window.assembleLead = { prepare: ensureReady, post: post };
})();
