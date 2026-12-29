// Assemble Capital — GA4 loader, conversion events, and attribution capture.
//
// Production measurement ID: G-676QQYXN22 (GA4 property 551599429).
// Production hosts: assemble.capital, www.assemble.capital.
//
// This is a static site with no build step. The browser cannot read
// VERCEL_ENV or NEXT_PUBLIC_GA_MEASUREMENT_ID, so those variables are not
// consulted. The tag is requested only after a hostname allowlist check,
// which also keeps the production *.vercel.app alias, preview deployments,
// localhost, and every other host out of the production property.
// vercel.json redirects www.assemble.capital to the apex host before HTML
// is served; both hosts stay allowlisted in case that redirect is bypassed.
//
// Ad pixels stay dormant until IDs are filled in below. Empty values are a
// strict no-op: no third-party ad script is requested. When configured, Meta
// Pixel and Google Ads load on production hosts only, after analytics consent,
// and only when Global Privacy Control is off. See TRACKING.md for the Meta
// Pixel ID, Meta domain verification, and Google Ads ID / conversion label.
//
// Google Analytics does not load, and sets no cookies, until the visitor
// accepts analytics in the cookie banner (js/consent.js). Consent Mode
// defaults stay denied until that accept.
(function () {
  'use strict';

  var MEASUREMENT_ID = 'G-676QQYXN22';
  // Leave blank until the real IDs exist. Do not put placeholder or sample IDs here.
  var META_PIXEL_ID = '';
  var GOOGLE_ADS_ID = '';
  var GOOGLE_ADS_LEAD_LABEL = '';
  var PRODUCTION_HOSTS = {
    'assemble.capital': true,
    'www.assemble.capital': true
  };
  var ATTR_KEYS = [
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_term',
    'utm_content',
    'gclid',
    'fbclid'
  ];
  var FIRST_TOUCH_KEY = 'ac_attr_first';
  var SESSION_KEY = 'ac_attr_session';
  var ATTR_VALUE_MAX = 200;
  var ATTR_URL_MAX = 500;

  if (window.__assembleAnalytics) return;
  window.__assembleAnalytics = true;

  function productionHost() {
    var host = String((window.location && window.location.hostname) || '');
    host = host.toLowerCase().replace(/\.$/, '');
    return PRODUCTION_HOSTS[host] === true;
  }

  function gpcEnabled() {
    try {
      return navigator.globalPrivacyControl === true;
    } catch (err) {
      return false;
    }
  }

  var CONSENT_KEY = 'ac_consent';

  function storedConsent() {
    try {
      if (typeof window.assembleConsentChoice === 'function') {
        return window.assembleConsentChoice();
      }
    } catch (err) { /* consent.js not loaded */ }
    try {
      var value = window.localStorage && window.localStorage.getItem(CONSENT_KEY);
      return value === 'accepted' || value === 'rejected' ? value : '';
    } catch (err2) {
      return '';
    }
  }

  function analyticsConsented() {
    return !gpcEnabled() && storedConsent() === 'accepted';
  }

  function adsAllowed() {
    return productionHost() && analyticsConsented();
  }

  function configuredId(value, pattern) {
    var id = String(value || '').trim();
    return pattern.test(id) ? id : '';
  }

  var metaPixelId = configuredId(META_PIXEL_ID, /^\d{5,20}$/);
  var googleAdsId = configuredId(GOOGLE_ADS_ID, /^AW-\d{6,16}$/);
  var googleAdsLeadLabel = configuredId(GOOGLE_ADS_LEAD_LABEL, /^[A-Za-z0-9_-]{1,64}$/);

  var enabled = productionHost() && analyticsConsented();

  // Never forward free-text or contact fields. form_name is the only
  // parameter the conversion events are supposed to carry.
  var BLOCKED_KEYS = {
    email: true,
    phone: true,
    tel: true,
    name: true,
    first: true,
    last: true,
    first_name: true,
    last_name: true,
    full_name: true,
    message: true,
    notes: true,
    accredited: true,
    range: true,
    address: true,
    company: true,
    referred: true,
    asking_price: true,
    investment: true,
    role: true
  };

  function looksSensitive(value) {
    if (typeof value !== 'string') return false;
    if (value.indexOf('@') !== -1) return true;
    if (/^(tel:|mailto:)/i.test(value)) return true;
    if (/\d{3}[^\d]?\d{3}[^\d]?\d{4}/.test(value)) return true;
    return false;
  }

  function safeParams(params) {
    var out = {};
    if (!params) return out;
    for (var key in params) {
      if (!Object.prototype.hasOwnProperty.call(params, key)) continue;
      if (BLOCKED_KEYS[String(key).toLowerCase()]) continue;
      if (looksSensitive(params[key])) continue;
      out[key] = params[key];
    }
    return out;
  }

  function capAttr(value, max) {
    var text = String(value == null ? '' : value).replace(/[\u0000-\u001F\u007F]/g, '').trim();
    if (!text) return '';
    return text.slice(0, max);
  }

  function queryParam(name) {
    var search = String((window.location && window.location.search) || '');
    if (search.charAt(0) === '?') search = search.slice(1);
    if (!search) return '';
    var parts = search.split('&');
    for (var i = 0; i < parts.length; i++) {
      if (!parts[i]) continue;
      var pair = parts[i].split('=');
      var key = pair[0] || '';
      try { key = decodeURIComponent(key.replace(/\+/g, ' ')); } catch (err) { /* keep raw */ }
      if (key !== name) continue;
      var raw = pair.length > 1 ? pair.slice(1).join('=') : '';
      try { return decodeURIComponent(raw.replace(/\+/g, ' ')); } catch (err2) { return raw; }
    }
    return '';
  }

  function landingPage() {
    var path = String((window.location && window.location.pathname) || '/');
    var search = String((window.location && window.location.search) || '');
    return capAttr(path + search, ATTR_URL_MAX) || '/';
  }

  function currentTouch() {
    var touch = {
      landing_page: landingPage(),
      referrer: capAttr(document.referrer || '', ATTR_URL_MAX)
    };
    for (var i = 0; i < ATTR_KEYS.length; i++) {
      touch[ATTR_KEYS[i]] = capAttr(queryParam(ATTR_KEYS[i]), ATTR_VALUE_MAX);
    }
    return touch;
  }

  function hasCampaign(touch) {
    if (!touch) return false;
    for (var i = 0; i < ATTR_KEYS.length; i++) {
      if (touch[ATTR_KEYS[i]]) return true;
    }
    return false;
  }

  function readStore(store, key) {
    try {
      if (!store || typeof store.getItem !== 'function') return null;
      var raw = store.getItem(key);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (err) {
      return null;
    }
  }

  function writeStore(store, key, value) {
    try {
      if (!store || typeof store.setItem !== 'function') return;
      store.setItem(key, JSON.stringify(value));
    } catch (err) { /* private mode or blocked storage */ }
  }

  function normalizeTouch(raw) {
    var touch = {
      landing_page: capAttr(raw && raw.landing_page, ATTR_URL_MAX),
      referrer: capAttr(raw && raw.referrer, ATTR_URL_MAX)
    };
    for (var i = 0; i < ATTR_KEYS.length; i++) {
      touch[ATTR_KEYS[i]] = capAttr(raw && raw[ATTR_KEYS[i]], ATTR_VALUE_MAX);
    }
    return touch;
  }

  var memoryFirst = null;
  var memorySession = null;

  function captureAttribution() {
    var current = currentTouch();
    var first = normalizeTouch(readStore(window.localStorage, FIRST_TOUCH_KEY) || memoryFirst);
    if (!first.landing_page) {
      first = current;
      memoryFirst = first;
      writeStore(window.localStorage, FIRST_TOUCH_KEY, first);
    } else {
      memoryFirst = first;
    }

    var session = normalizeTouch(readStore(window.sessionStorage, SESSION_KEY) || memorySession);
    if (!session.landing_page) {
      session = current;
    } else if (hasCampaign(current)) {
      for (var i = 0; i < ATTR_KEYS.length; i++) {
        if (current[ATTR_KEYS[i]]) session[ATTR_KEYS[i]] = current[ATTR_KEYS[i]];
      }
    }
    memorySession = session;
    writeStore(window.sessionStorage, SESSION_KEY, session);
  }

  function attribution() {
    captureAttribution();
    return {
      first_touch: normalizeTouch(memoryFirst),
      session: normalizeTouch(memorySession)
    };
  }

  captureAttribution();
  window.assembleAttribution = attribution;

  function fireLeadPixels(formName) {
    var name = capAttr(formName, 80);
    if (!adsAllowed()) return;
    if (metaPixelId && typeof window.fbq === 'function') {
      window.fbq('track', 'Lead', { content_name: name });
    }
    if (googleAdsId && googleAdsLeadLabel && typeof window.gtag === 'function') {
      window.gtag('event', 'conversion', {
        send_to: googleAdsId + '/' + googleAdsLeadLabel
      });
    }
  }

  function track(name, params) {
    var safe = safeParams(params);
    if (name === 'generate_lead') fireLeadPixels(safe.form_name);
    if (!productionHost() || !analyticsConsented() || typeof window.gtag !== 'function') return;
    window.gtag('event', name, safe);
  }

  window.assembleTrack = track;
  window.assembleGaEnabled = enabled;

  function injectScript(src) {
    if (document.querySelector('script[src="' + src + '"]')) return;
    var script = document.createElement('script');
    script.async = true;
    script.src = src;
    document.head.appendChild(script);
  }

  function afterLoadIdle(fn) {
    var whenIdle = function () {
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(fn, { timeout: 3000 });
      } else {
        setTimeout(fn, 1500);
      }
    };
    if (document.readyState === 'complete' || typeof window.addEventListener !== 'function') {
      whenIdle();
    } else {
      window.addEventListener('load', whenIdle, { once: true });
    }
  }

  var gaStarted = false;
  var adsStarted = false;

  function clearAnalyticsCookies() {
    try {
      var cookies = String(document.cookie || '').split(';');
      var host = String((window.location && window.location.hostname) || '');
      var domains = ['', host, '.' + host.replace(/^www\./, '')];
      for (var i = 0; i < cookies.length; i++) {
        var name = cookies[i].split('=')[0].replace(/^\s+|\s+$/g, '');
        if (name.indexOf('_ga') !== 0 && name.indexOf('_gid') !== 0) continue;
        for (var d = 0; d < domains.length; d++) {
          var domain = domains[d] ? '; domain=' + domains[d] : '';
          document.cookie = name + '=; Max-Age=0; path=/' + domain;
        }
      }
    } catch (err) { /* cookie access can throw in restricted contexts */ }
  }

  function startGoogleAnalytics() {
    if (gaStarted || !productionHost() || !analyticsConsented()) return;
    gaStarted = true;
    enabled = true;
    window.assembleGaEnabled = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('consent', 'default', {
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'denied'
    });
    window.gtag('consent', 'update', {
      analytics_storage: 'granted'
    });
    window.gtag('js', new Date());
    window.gtag('config', MEASUREMENT_ID);
    if (adsAllowed() && googleAdsId) {
      window.gtag('config', googleAdsId);
    }

    // gtag.js is the heaviest main-thread script on the site (~150 ms long
    // task, 184 kB). Calls above queue in dataLayer, so it is requested only
    // after the page has loaded and the browser is idle; nothing is lost.
    var src = 'https://www.googletagmanager.com/gtag/js?id=' + MEASUREMENT_ID;
    var injected = false;
    var inject = function () {
      if (injected) return;
      injected = true;
      injectScript(src);
    };
    afterLoadIdle(inject);
  }

  function startAdPixels() {
    if (adsStarted || !adsAllowed() || !metaPixelId) return;
    adsStarted = true;
    if (typeof window.fbq !== 'function') {
      window.fbq = function () {
        window.fbq.queue.push(arguments);
      };
      window.fbq.queue = [];
      window.fbq.loaded = true;
      window.fbq.version = '2.0';
    }
    window.fbq('init', metaPixelId);
    window.fbq('track', 'PageView');
    afterLoadIdle(function () {
      injectScript('https://connect.facebook.net/en_US/fbevents.js');
    });
  }

  function syncTracking() {
    enabled = productionHost() && analyticsConsented();
    window.assembleGaEnabled = enabled;
    if (enabled) {
      startGoogleAnalytics();
      startAdPixels();
      return;
    }
    if (typeof window.gtag === 'function') {
      window.gtag('consent', 'update', {
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'denied'
      });
    }
    clearAnalyticsCookies();
  }

  syncTracking();
  window.addEventListener('assemble:consent', syncTracking);

  // One listener for the whole document. The href is not sent: on this site
  // the visible link text is the address or phone number.
  document.addEventListener('click', function (event) {
    var node = event.target;
    var anchor = null;
    while (node && node !== document) {
      if (node.nodeName === 'A') { anchor = node; break; }
      node = node.parentNode;
    }
    if (!anchor || !anchor.getAttribute) return;
    var href = String(anchor.getAttribute('href') || '');
    var lower = href.slice(0, 7).toLowerCase();
    if (lower.indexOf('tel:') === 0) track('click_to_call');
    else if (lower.indexOf('mailto:') === 0) track('click_to_email');
  });
})();
