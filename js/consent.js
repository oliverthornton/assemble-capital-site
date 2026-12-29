// Assemble Capital — cookie consent banner and opt-out.
//
// Choice is stored in localStorage as ac_consent = "accepted" | "rejected".
// Google Analytics must not load until the visitor accepts. A Global Privacy
// Control signal is treated as a reject. The footer "Do Not Sell or Share"
// link sets the same reject and reopens this banner.
(function () {
  'use strict';

  var STORAGE_KEY = 'ac_consent';
  var BANNER_ID = 'cookie-consent';

  if (window.__assembleConsent) return;
  window.__assembleConsent = true;

  function gpcEnabled() {
    try {
      return navigator.globalPrivacyControl === true;
    } catch (err) {
      return false;
    }
  }

  function readChoice() {
    try {
      var value = window.localStorage.getItem(STORAGE_KEY);
      return value === 'accepted' || value === 'rejected' ? value : '';
    } catch (err) {
      return '';
    }
  }

  function writeChoice(value) {
    try {
      window.localStorage.setItem(STORAGE_KEY, value);
    } catch (err) { /* private mode or blocked storage */ }
  }

  function privacyHref() {
    return '/privacy.html';
  }

  function currentChoice() {
    if (gpcEnabled()) return 'rejected';
    return readChoice();
  }

  function analyticsAllowed() {
    return currentChoice() === 'accepted';
  }

  function emitChange() {
    var detail = { choice: currentChoice(), analyticsAllowed: analyticsAllowed(), gpc: gpcEnabled() };
    try {
      window.dispatchEvent(new CustomEvent('assemble:consent', { detail: detail }));
    } catch (err) {
      var event = document.createEvent('Event');
      event.initEvent('assemble:consent', true, true);
      event.detail = detail;
      window.dispatchEvent(event);
    }
  }

  function banner() {
    return document.getElementById(BANNER_ID);
  }

  function hideBanner() {
    var node = banner();
    if (node && node.parentNode) node.parentNode.removeChild(node);
    document.documentElement.classList.remove('cookie-banner-open');
  }

  function setChoice(value, options) {
    var next = value === 'accepted' ? 'accepted' : 'rejected';
    if (gpcEnabled() && next === 'accepted') next = 'rejected';
    writeChoice(next);
    emitChange();
    if (!options || options.hide !== false) hideBanner();
    return next;
  }

  function buildBanner() {
    if (banner() || !document.body) return;
    var wrap = document.createElement('div');
    wrap.id = BANNER_ID;
    wrap.className = 'cookie-banner';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'false');
    wrap.setAttribute('aria-labelledby', 'cookie-consent-title');
    wrap.setAttribute('aria-describedby', 'cookie-consent-copy');

    var title = document.createElement('p');
    title.id = 'cookie-consent-title';
    title.className = 'cookie-banner-title';
    title.textContent = 'Cookies';

    var copy = document.createElement('p');
    copy.id = 'cookie-consent-copy';
    copy.className = 'cookie-banner-copy';
    copy.appendChild(document.createTextNode('We use essential storage to run this site. With your permission we use Google Analytics to measure visits. See the '));
    var privacy = document.createElement('a');
    privacy.href = privacyHref();
    privacy.textContent = 'Privacy Policy';
    copy.appendChild(privacy);
    copy.appendChild(document.createTextNode('.'));

    if (gpcEnabled()) {
      copy.appendChild(document.createTextNode(' Your browser sent a Global Privacy Control signal, so analytics stays off.'));
    } else if (readChoice() === 'rejected') {
      copy.appendChild(document.createTextNode(' Analytics is currently off.'));
    }

    var actions = document.createElement('div');
    actions.className = 'cookie-banner-actions';

    var reject = document.createElement('button');
    reject.type = 'button';
    reject.className = 'btn cookie-banner-reject';
    reject.textContent = 'Reject';
    reject.addEventListener('click', function () { setChoice('rejected'); });

    var accept = document.createElement('button');
    accept.type = 'button';
    accept.className = 'btn solid cookie-banner-accept';
    accept.textContent = 'Accept';
    accept.addEventListener('click', function () { setChoice('accepted'); });

    actions.appendChild(reject);
    if (!gpcEnabled()) actions.appendChild(accept);

    wrap.appendChild(title);
    wrap.appendChild(copy);
    wrap.appendChild(actions);
    document.body.appendChild(wrap);
    document.documentElement.classList.add('cookie-banner-open');
    reject.focus();
  }

  function showBanner() {
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', showBanner, { once: true });
      return;
    }
    hideBanner();
    buildBanner();
  }

  function maybeShowBanner() {
    if (gpcEnabled()) return;
    if (readChoice()) return;
    showBanner();
  }

  function onOptOutClick(event) {
    var node = event.target;
    var link = null;
    while (node && node !== document) {
      if (node.getAttribute && node.getAttribute('data-cookie-optout') != null) {
        link = node;
        break;
      }
      node = node.parentNode;
    }
    if (!link) return;
    event.preventDefault();
    setChoice('rejected', { hide: false });
    showBanner();
  }

  window.assembleConsentChoice = currentChoice;
  window.assembleAnalyticsAllowed = analyticsAllowed;
  window.assembleSetConsent = setChoice;
  window.assembleShowConsentBanner = showBanner;

  if (gpcEnabled() && readChoice() !== 'rejected') writeChoice('rejected');

  document.addEventListener('click', onOptOutClick);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', maybeShowBanner, { once: true });
  } else {
    maybeShowBanner();
  }
})();
