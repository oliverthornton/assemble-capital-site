// Assemble Capital — shared behaviors

// Header: transparent over hero, solid after scroll
const head = document.querySelector('.site-head');
if (head && !head.classList.contains('always-solid')) {
  // One class toggle per frame at most. The first check waits for the first
  // frame, so it doesn't force a layout while the page is still parsing.
  let queued = false;
  const update = () => { queued = false; head.classList.toggle('solid', window.scrollY > 40); };
  const onScroll = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });
}

// Modal helper: make everything outside `keep` inert, so Tab and screen
// readers stay inside an open menu or dialog. Returns an undo function.
const isolate = (keep) => {
  const marked = [];
  keep.forEach((el) => {
    for (let node = el; node && node !== document.body; node = node.parentElement) {
      const parent = node.parentElement;
      if (!parent) break;
      [...parent.children].forEach((sib) => {
        if (sib.inert || keep.some((k) => sib.contains(k)) || sib.tagName === 'SCRIPT') return;
        sib.inert = true; marked.push(sib);
      });
    }
  });
  return () => marked.forEach((el) => { el.inert = false; });
};

// Primary navigation: full-screen menu on small screens, grouped dropdowns everywhere
const menuBtn = document.querySelector('.menu-btn');
const nav = document.querySelector('.site-nav');
if (menuBtn && nav) {
  const groups = Array.from(nav.querySelectorAll('.nav-dd'));
  const closeGroups = (except) => groups.forEach((g) => {
    if (g === except) return;
    g.classList.remove('open');
    const t = g.querySelector('.nav-dd-toggle'); if (t) t.setAttribute('aria-expanded', 'false');
  });
  let release = null;
  const setOpen = (open) => {
    nav.classList.toggle('open', open);
    document.body.classList.toggle('nav-locked', open);
    menuBtn.textContent = open ? 'Close' : 'Menu';
    menuBtn.setAttribute('aria-expanded', open);
    if (open && !release) release = isolate([menuBtn, nav]);
    if (!open) { release?.(); release = null; closeGroups(); }
  };
  menuBtn.addEventListener('click', () => setOpen(!nav.classList.contains('open')));
  groups.forEach((g) => {
    const t = g.querySelector('.nav-dd-toggle');
    if (!t) return;
    t.addEventListener('click', () => {
      const open = !g.classList.contains('open');
      closeGroups(g);
      g.classList.toggle('open', open);
      t.setAttribute('aria-expanded', open);
    });
  });
  // Following a link (including in-page anchors) closes the menu
  nav.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => setOpen(false)));
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (nav.classList.contains('open')) { setOpen(false); menuBtn.focus(); } else closeGroups();
  });
  document.addEventListener('click', (e) => { if (!nav.contains(e.target) && !nav.classList.contains('open')) closeGroups(); });
}

// Scrollable tables: keyboard users can reach and scroll them (axe scrollable-region-focusable)
document.querySelectorAll('.table-scroll').forEach((box) => {
  const table = box.querySelector('table');
  const cap = table?.querySelector('caption')?.textContent.trim();
  box.setAttribute('tabindex', '0');
  box.setAttribute('role', 'region');
  box.setAttribute('aria-label', cap || table?.getAttribute('aria-label') || 'Scrollable table');
});

// Project carousel
document.querySelectorAll('[data-carousel]').forEach((carousel) => {
  const slides = carousel.querySelectorAll('.slide');
  const count = carousel.querySelector('.c-count');
  const prev = carousel.querySelector('.c-prev');
  const next = carousel.querySelector('.c-next');
  if (!slides.length) return;
  let i = 0;

  // Manual only: no autoplay, so nothing moves on its own (WCAG 2.2.2)
  const show = (n) => {
    i = (n + slides.length) % slides.length;
    slides.forEach((s, k) => s.classList.toggle('is-active', k === i));
    if (count) count.textContent = String(i + 1).padStart(2, '0') + ' / ' + String(slides.length).padStart(2, '0');
  };

  prev?.addEventListener('click', () => show(i - 1));
  next?.addEventListener('click', () => show(i + 1));

  // basic swipe support
  let x0 = null;
  carousel.addEventListener('pointerdown', (e) => { x0 = e.clientX; }, { passive: true });
  carousel.addEventListener('pointerup', (e) => {
    if (x0 === null) return;
    const dx = e.clientX - x0;
    if (Math.abs(dx) > 45) show(i + (dx < 0 ? 1 : -1));
    x0 = null;
  }, { passive: true });

  show(0);
});

// Property gallery lightbox
(() => {
  const gallery = document.querySelector('.gallery');
  const box = document.querySelector('.lightbox');
  if (!gallery || !box) return;
  // grid shows thumbnails; the lightbox loads the full-size image
  const shots = [...gallery.querySelectorAll('button')].map((b) => {
    const img = b.querySelector('img');
    return { src: b.dataset.full || img.src, alt: img.alt };
  });
  const view = box.querySelector('img');
  const count = box.querySelector('.lb-count');
  let i = 0;
  let lastFocus = null;
  let release = null;

  const render = () => {
    view.src = shots[i].src;
    view.alt = shots[i].alt;
    if (count) count.textContent = String(i + 1).padStart(2, '0') + ' / ' + String(shots.length).padStart(2, '0');
  };
  const open = (n) => {
    lastFocus = document.activeElement;
    i = n; render();
    box.classList.add('open');
    document.body.style.overflow = 'hidden';
    release = isolate([box]);
    box.querySelector('.lb-close').focus();
  };
  const close = () => {
    box.classList.remove('open');
    document.body.style.overflow = '';
    release?.(); release = null;
    lastFocus?.focus();
  };
  const step = (d) => { i = (i + d + shots.length) % shots.length; render(); };

  gallery.querySelectorAll('button').forEach((b, n) => b.addEventListener('click', () => open(n)));
  box.querySelector('.lb-close').addEventListener('click', close);
  box.querySelector('.lb-prev').addEventListener('click', () => step(-1));
  box.querySelector('.lb-next').addEventListener('click', () => step(1));
  box.addEventListener('click', (e) => { if (e.target === box) close(); });
  document.addEventListener('keydown', (e) => {
    if (!box.classList.contains('open')) return;
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowLeft') step(-1);
    if (e.key === 'ArrowRight') step(1);
  });
})();

// Investor intake: scheduling link + Cash Flow Portal form.
// Fill these in once the scheduler and the CFP lead-capture form exist; until then
// "Schedule an intro call" links fall back to the inquiry form, which posts to /api/lead.
const INTAKE = {
  SCHEDULER_URL: '',   // e.g. a Calendly or Cash Flow Portal booking link
  CFP_FORM_URL: '',    // Cash Flow Portal lead-capture form (embedded in an iframe)
  CFP_FORM_HEIGHT: 980,
};

(function () {
  const track = (name, params) => { if (window.assembleTrack) window.assembleTrack(name, params); };

  document.querySelectorAll('[data-schedule]').forEach((a) => {
    if (INTAKE.SCHEDULER_URL) {
      a.href = INTAKE.SCHEDULER_URL;
      a.target = '_blank';
      a.rel = 'noopener';
    }
    a.addEventListener('click', () => track('schedule_call_click', { page: location.pathname }));
  });
  if (INTAKE.SCHEDULER_URL) document.querySelectorAll('[data-schedule-only]').forEach((el) => { el.style.display = ''; });

  if (INTAKE.CFP_FORM_URL) {
    document.querySelectorAll('[data-cfp-embed]').forEach((box) => {
      const f = document.createElement('iframe');
      f.src = INTAKE.CFP_FORM_URL;
      f.title = 'Join the Assemble Capital investor network';
      f.loading = 'lazy';
      f.style.cssText = 'width:100%;border:0;min-height:' + INTAKE.CFP_FORM_HEIGHT + 'px;background:transparent';
      box.replaceChildren(f);
    });
  }

  // The inquiry form posts to /api/lead. It uses novalidate so the page, not the
  // browser, reports problems: an invalid submit marks the fields, says which ones
  // in the status line and moves focus to the first. generate_lead counts once per
  // page view, only after the server accepts a lead that was actually emailed.
  const form = document.querySelector('form.inquiry:not(.deal-form)');
  if (!form || form.dataset.gaLeadBound) return;
  form.dataset.gaLeadBound = '1';
  let leadCounted = false;
  let inFlight = false;
  const status = typeof form.querySelector === 'function' ? form.querySelector('.form-status') : null;
  const say = (msg, isError) => {
    if (!status) return;
    status.textContent = msg;
    status.classList.toggle('is-error', Boolean(isError));
  };
  const labelFor = (el) => {
    const group = el.closest && el.closest('[aria-labelledby]');
    if (group && group.dataset.errorLabel) return group.dataset.errorLabel;
    const byId = group && document.getElementById(group.getAttribute('aria-labelledby'));
    const own = el.id && form.querySelector('label[for="' + el.id + '"]');
    return ((byId || own || {}).textContent || el.name || '').replace(/\s*\(optional\)\s*/i, '').replace(/\?$/, '').trim();
  };
  const invalidFields = () => Array.prototype.filter.call(form.elements || [], (el) => el.validity && !el.validity.valid);
  const markInvalid = () => {
    const bad = invalidFields();
    const seen = {};
    const names = [];
    bad.forEach((el) => {
      el.setAttribute('aria-invalid', 'true');
      const key = el.type === 'radio' ? 'radio:' + el.name : el.name;
      if (seen[key]) return;
      seen[key] = true;
      names.push(el.type === 'email' && el.value ? 'Email (check the address)' : labelFor(el));
    });
    say('Please complete: ' + names.join(', ') + '.', true);
    if (bad[0] && typeof bad[0].focus === 'function') bad[0].focus();
  };
  const clearMark = (e) => {
    const el = e.target;
    if (!el || !el.validity) return;
    const peers = el.type === 'radio' ? form.querySelectorAll('input[name="' + el.name + '"]') : [el];
    Array.prototype.forEach.call(peers, (p) => { if (p.validity.valid) p.removeAttribute('aria-invalid'); });
  };
  form.addEventListener('input', clearMark);
  form.addEventListener('change', clearMark);
  const failureMessage = (error) => {
    if (error === 'verification') return 'Please complete the verification and try again.';
    if (error === 'rate_limit') return 'Please wait a few minutes and try again, or email info@assemble.capital.';
    return 'Something went wrong sending your message. Please email us at info@assemble.capital or call (310) 704-1794.';
  };
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (inFlight) return;
    if (typeof form.checkValidity === 'function' && !form.checkValidity()) {
      markInvalid();
      return;
    }
    const d = new FormData(form);
    if (String(d.get('website') || '').trim()) {
      say('Thank you. A principal will follow up personally.');
      return;
    }
    const lead = window.assembleLead;
    if (!lead || typeof lead.post !== 'function') {
      say(failureMessage('delivery'), true);
      return;
    }
    const payload = {
      context: 'investor-network',
      page: location.pathname,
      first: d.get('first') || '',
      last: d.get('last') || '',
      email: d.get('email') || '',
      phone: d.get('phone') || '',
      accredited: d.get('accredited') || '',
      interest: (typeof d.getAll === 'function' ? d.getAll('interest') : []).join(', '),
      range: d.get('range') || '',
      experience: d.get('experience') || '',
      heard: d.get('heard') || '',
      referred: d.get('referred') || '',
      message: d.get('message') || '',
    };
    if (typeof window.assembleAttribution === 'function') {
      payload.attribution = window.assembleAttribution();
    }
    inFlight = true;
    const button = typeof form.querySelector === 'function' ? form.querySelector('button[type="submit"]') : null;
    if (button) button.disabled = true;
    say('Sending…');
    try {
      const result = await lead.post(payload);
      if (!result || !result.accepted) {
        say(failureMessage(result && result.error), true);
        return;
      }
      say('Thank you. A principal will follow up personally.');
      if (!leadCounted && result.delivered) {
        leadCounted = true;
        track('generate_lead', { form_name: 'investor_network' });
      }
    } catch (err) {
      say(failureMessage('delivery'), true);
    } finally {
      inFlight = false;
      if (button) button.disabled = false;
    }
  });
})();

// FAQ topic nav — highlight the topic in view
(function () {
  var nav = document.querySelector('.faq2-nav'); if (!nav || !('IntersectionObserver' in window)) return;
  var links = Array.prototype.slice.call(nav.querySelectorAll('a'));
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (e.isIntersecting) links.forEach(function (l) { l.classList.toggle('on', l.getAttribute('href') === '#' + e.target.id); });
    });
  }, { rootMargin: '-30% 0px -60% 0px' });
  document.querySelectorAll('.faq2-group').forEach(function (g) { io.observe(g); });
})();

// Blog index: collapse long topic sections behind "Show all"
(function () {
  const btns = document.querySelectorAll('[data-more]');
  if (!btns.length) return;
  document.documentElement.classList.add('js-topics');
  btns.forEach((b) => {
    const grid = b.previousElementSibling;
    const label = b.textContent;
    b.addEventListener('click', () => {
      const open = grid.classList.toggle('expanded');
      b.textContent = open ? 'Show fewer' : label;
      if (!open) grid.closest('section').scrollIntoView();
    });
  });
})();

// Homepage topic tabs (FAQ, Insights): one tab bar + panels per [data-tabgroup]
(function () {
  const groups = document.querySelectorAll('[data-tabgroup]');
  if (!groups.length) return;
  document.documentElement.classList.add('js-faq');
  groups.forEach((g) => {
    const tabs = g.querySelectorAll('.faq-tabs [data-tab]');
    const panels = g.querySelectorAll('[data-panel]');
    const more = g.querySelector('[data-tab-more]');
    const show = (t) => {
      tabs.forEach((x) => x.setAttribute('aria-selected', String(x === t)));
      panels.forEach((p) => { p.hidden = p.dataset.panel !== t.dataset.tab; });
      if (more && t.dataset.moreHref) { more.href = t.dataset.moreHref; more.innerHTML = t.dataset.moreLabel + ' &rarr;'; }
    };
    tabs.forEach((t) => t.addEventListener('click', () => show(t)));
    if (tabs.length) show(tabs[0]);
  });
})();
