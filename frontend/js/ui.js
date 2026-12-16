/**
 * Shared view helpers: header/footer, toasts, formatting and small components.
 */
(function () {
  const { Session, Cart } = window.Api;

  const LOCALE = window.I18N?.locale || 'en-CA';
  const money = (n) => new Intl.NumberFormat(LOCALE, { style: 'currency', currency: 'CAD' }).format(n || 0);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const qs = (sel, root = document) => root.querySelector(sel);
  const qsa = (sel, root = document) => [...root.querySelectorAll(sel)];
  const param = (k) => new URLSearchParams(location.search).get(k);
  const date = (d) => new Date(d).toLocaleDateString(LOCALE, { year: 'numeric', month: 'short', day: 'numeric' });
  const dateTime = (d) => new Date(d).toLocaleString(LOCALE, { dateStyle: 'medium', timeStyle: 'short' });
  /** "Sep 2026" / "septembre 2026" (release dates are stored as UTC midnight). */
  const monthYear = (d, month = 'short') => new Date(d).toLocaleDateString(LOCALE, { month, year: 'numeric', timeZone: 'UTC' });
  const number = (n) => Number(n || 0).toLocaleString(LOCALE);
  const isFr = () => window.I18N?.lang === 'fr';
  /** The product description in the chosen language (French when the product has one). */
  const describe = (item) => (isFr() && item.descriptionFr) || item.description || '';

  const TAX = { AB: 0.05, BC: 0.12, MB: 0.12, NB: 0.15, NL: 0.15, NS: 0.14, NT: 0.05, NU: 0.05, ON: 0.13, PE: 0.15, QC: 0.14975, SK: 0.11, YT: 0.05 };
  const PROVINCES = Object.keys(TAX);

  /** "4700 Keele St, Unit 12" */
  const streetLine = (a) => (a ? `${a.street}${a.unit ? `, ${a.unit}` : ''}` : '');

  function stars(rating, count) {
    const full = Math.round(rating || 0);
    const s = '★★★★★'.slice(0, full) + '☆☆☆☆☆'.slice(0, 5 - full);
    return `<span class="stars" aria-label="${rating || 0} out of 5 stars"><span aria-hidden="true">${s}</span>${count !== undefined ? ` <span class="muted">(${count})</span>` : ''}</span>`;
  }

  function stockBadge(item) {
    if (!item.inStock) return '<span class="badge badge-out">Sold out</span>';
    if (item.lowStock) return `<span class="badge badge-low">Almost gone - ${item.quantity} left</span>`;
    return '';
  }

  function toast(message, type = 'ok') {
    let host = qs('#toasts');
    if (!host) {
      host = document.createElement('div');
      host.id = 'toasts';
      host.setAttribute('role', 'status');
      host.setAttribute('aria-live', 'polite');
      document.body.appendChild(host);
    }
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.textContent = message;
    host.appendChild(el);
    setTimeout(() => el.classList.add('out'), 3200);
    setTimeout(() => el.remove(), 3600);
  }

  function header() {
    const user = Session.user;
    const page = location.pathname.split('/').pop() || 'index.html';
    const link = (href, label) => `<a href="${href}" class="${page === href ? 'active' : ''}">${label}</a>`;
    return `
      <a class="skip" href="#main">Skip to content</a>
      <div class="bar">
        <a class="brand" href="index.html" aria-label="Stack@York home">
          <img class="brand-logo" src="img/logo-mark.svg" alt="" width="34" height="34">
          <span>Stack<b>@</b>York</span>
        </a>
        <form class="search" action="index.html" role="search">
          <input type="search" name="q" placeholder="Search phones, laptops, brands..." aria-label="Search products" value="${esc(param('q') || '')}" autocomplete="off" aria-autocomplete="list" aria-controls="suggest" aria-expanded="false">
          <button type="submit" aria-label="Search"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg></button>
        </form>
        <nav class="nav" aria-label="Main">
          <div class="shop-menu">
            <button type="button" class="linklike shop-toggle ${page === 'index.html' ? 'active' : ''}" aria-expanded="false" aria-controls="shop-panel">Shop <span aria-hidden="true">&#9662;</span></button>
            <div class="shop-panel card" id="shop-panel" hidden></div>
          </div>
          ${user?.role === 'admin' ? link('admin.html', 'Admin') : ''}
          ${user ? accountMenu(user, page) : `${link('login.html', 'Sign in')}${link('register.html', 'Register')}`}
          <a href="cart.html" class="cart-link ${page === 'cart.html' ? 'active' : ''}" aria-label="Shopping cart">
            Cart <span class="count" data-cart-count hidden>0</span>
          </a>
          ${langButton()}
        </nav>
      </div>`;
  }

  /** "Hi, Name" menu: account, switch to another signed-in account, add an account, sign out. */
  function accountMenu(user, page) {
    const others = Session.accounts.filter((a) => a.user._id !== user._id);
    return `<div class="acct-menu">
      <button type="button" class="linklike acct-toggle ${page === 'account.html' ? 'active' : ''}" aria-expanded="false" aria-controls="acct-panel">Hi, ${esc(user.firstName)} <span aria-hidden="true">&#9662;</span></button>
      <div class="acct-panel card" id="acct-panel" hidden>
        <div class="acct-who"><strong>${esc(user.firstName)} ${esc(user.lastName || '')}</strong><span class="muted small">${esc(user.email || '')}</span></div>
        <a href="account.html">My account</a>
        <a href="account.html#orders">My orders</a>
        ${others.length ? `<div class="suggest-title" style="margin-top:8px">Switch account</div>${others.map((a) => `<button type="button" class="acct-switch" data-switch="${esc(a.user._id)}"><span class="avatar">${esc((a.user.firstName || '?')[0])}</span><span><strong>${esc(a.user.firstName)} ${esc(a.user.lastName || '')}</strong><br><span class="muted small">${esc(a.user.email)}</span></span></button>`).join('')}` : ''}
        <a href="login.html?add=1">+ Add another account</a>
        <button type="button" class="linklike acct-out" data-logout>Sign out</button>
      </div>
    </div>`;
  }

  /** EN | FR switch. Each language is written in its own language so anyone can find it. */
  function langButton() {
    const fr = isFr();
    return `<button type="button" class="lang-toggle" data-lang="${fr ? 'en' : 'fr'}" data-no-i18n lang="${fr ? 'en' : 'fr'}"
      aria-label="${fr ? 'Switch to English / Passer à l’anglais' : 'Passer au français / Switch to French'}" title="${fr ? 'English' : 'Français'}">${fr ? 'EN' : 'FR'}</button>`;
  }

  function footer() {
    return `<div class="foot-inner">
      <div><strong>Stack@York</strong> &middot; Electronics e-store &middot; EECS 4413 team project</div>
      <div class="muted">Free shipping over $100 &middot; Prices in CAD &middot; Demo store - no real payments &middot; <a href="privacy.html">Privacy</a> &middot; <a href="terms.html">Terms</a> &middot; <a href="credits.html">Photo credits</a></div>
      <div class="lang-foot" data-no-i18n><button type="button" class="linklike ${isFr() ? '' : 'on'}" data-lang="en" lang="en" aria-pressed="${!isFr()}">English</button> | <button type="button" class="linklike ${isFr() ? 'on' : ''}" data-lang="fr" lang="fr" aria-pressed="${isFr()}">Français</button></div>
    </div>`;
  }

  function mountLayout() {
    const h = document.createElement('header');
    h.className = 'site-header';
    h.innerHTML = header();
    document.body.prepend(h);
    const f = document.createElement('footer');
    f.className = 'site-footer';
    f.innerHTML = footer();
    document.body.appendChild(f);
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-lang]');
      if (b && b.dataset.lang !== (window.I18N?.lang || 'en')) window.I18N?.set(b.dataset.lang);
    });
    h.addEventListener('click', async (e) => {
      if (e.target.closest('[data-logout]')) {
        await Session.logout();
        toast('You are signed out');
        setTimeout(() => { location.href = 'index.html'; }, 400);
        return;
      }
      const sw = e.target.closest('[data-switch]');
      if (sw) {
        try {
          await Session.switchTo(sw.dataset.switch);
          toast(`Switched to ${Session.user.firstName}`);
          setTimeout(() => location.reload(), 300);
        } catch (err) { toast(err.message, 'err'); h.innerHTML = header(); bindHeader(h); }
      }
    });
    Cart.refreshCount();
    bindHeader(h);
    window.addEventListener('session-expired', () => {
      h.innerHTML = header();
      Cart.refreshCount();
      bindHeader(h);
    });
  }

  /** Searches people often make - shown when the search box is clicked. */
  const POPULAR_SEARCHES = [
    { label: 'iPhone 16', href: 'index.html?q=iPhone#shop' },
    { label: 'MacBook Air', href: 'index.html?q=MacBook%20Air#shop' },
    { label: 'Galaxy phones', href: 'index.html?q=Galaxy&category=Phones#shop' },
    { label: 'Noise-cancelling headphones', href: 'index.html?q=noise#shop' },
    { label: 'Laptops under $1,000', href: 'index.html?category=Laptops&maxPrice=1000#shop' },
    { label: 'Smartwatches', href: 'index.html?category=Wearables#shop' },
    { label: 'Gifts under $200', href: 'index.html?maxPrice=200&inStock=true#shop' },
  ];

  /** Search suggestions (popular searches, then live product matches) and the Shop menu. */
  function bindHeader(h) {
    const form = h.querySelector('.search');
    const input = form.querySelector('input');
    const box = document.createElement('div');
    box.className = 'suggest card';
    box.id = 'suggest';
    box.hidden = true;
    form.appendChild(box);
    let timer;
    let seq = 0;
    const show = (html) => { box.innerHTML = html; box.hidden = false; input.setAttribute('aria-expanded', 'true'); };
    const hide = () => { box.hidden = true; input.setAttribute('aria-expanded', 'false'); };
    const popular = () => show(`<div class="suggest-title">Popular searches</div>
      <div class="suggest-chips">${POPULAR_SEARCHES.map((p) => `<a class="chip" href="${p.href}">${esc(p.label)}</a>`).join('')}</div>`);
    async function live(q) {
      const mine = ++seq;
      try {
        const { items } = await window.Api.api.get(`/items?q=${encodeURIComponent(q)}&limit=5&sort=popular`, { auth: false });
        if (mine !== seq || input.value.trim() !== q) return;
        show(items.length
          ? `<div class="suggest-title">Products</div>${items.map((i) => `<a class="suggest-item" href="product.html?id=${i._id}"><img src="${esc(i.imageUrl)}" alt="" width="48" height="36"><span><strong>${esc(i.name)}</strong><br><span class="muted small">${esc(i.brand)} &middot; ${money(i.price)}</span></span></a>`).join('')}
             <a class="suggest-all" href="index.html?q=${encodeURIComponent(q)}#shop">See all results for "${esc(q)}" &rarr;</a>`
          : `<div class="suggest-title">No products match "${esc(q)}"</div><div class="suggest-chips">${POPULAR_SEARCHES.slice(0, 5).map((p) => `<a class="chip" href="${p.href}">${esc(p.label)}</a>`).join('')}</div>`);
      } catch { hide(); }
    }
    const update = () => {
      clearTimeout(timer);
      const q = input.value.trim();
      if (q.length < 2) { seq += 1; popular(); return; }
      timer = setTimeout(() => live(q), 200);
    };
    input.addEventListener('focus', update);
    input.addEventListener('input', update);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { hide(); return; }
      if (e.key === 'ArrowDown' && !box.hidden) { e.preventDefault(); box.querySelector('a')?.focus(); }
    });
    box.addEventListener('keydown', (e) => {
      const links = [...box.querySelectorAll('a')];
      const i = links.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); links[Math.min(i + 1, links.length - 1)]?.focus(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); if (i <= 0) input.focus(); else links[i - 1].focus(); }
      if (e.key === 'Escape') { hide(); input.focus(); }
    });
    form.addEventListener('submit', (e) => { if (!input.value.trim()) { e.preventDefault(); input.focus(); } });

    // Shop menu: categories and brands
    const toggle = h.querySelector('.shop-toggle');
    const panel = h.querySelector('#shop-panel');
    let loaded = false;
    async function fill() {
      if (loaded) return;
      loaded = true;
      try {
        const [{ categories }, { brands }] = await Promise.all([
          window.Api.api.get('/items/categories', { auth: false }),
          window.Api.api.get('/items/brands', { auth: false }),
        ]);
        panel.innerHTML = `
          <div><div class="suggest-title">Categories</div>
            <a href="index.html#shop">All products</a>
            ${categories.map((c) => `<a href="index.html?category=${encodeURIComponent(c.name)}#shop">${esc(c.name)} <span class="muted small">${c.count}</span></a>`).join('')}</div>
          <div><div class="suggest-title">Brands</div>
            ${brands.map((b) => `<a href="index.html?brand=${encodeURIComponent(b)}#shop">${esc(b)}</a>`).join('')}</div>
          <div><div class="suggest-title">Browse</div>
            <a href="index.html?sort=popular#shop">Best sellers</a>
            <a href="index.html?featured=true#shop">Hot right now</a>
            <a href="index.html?sort=newest#shop">New arrivals</a>
            <a href="index.html?inStock=true#shop">In stock</a></div>`;
      } catch { panel.innerHTML = '<a href="index.html#shop">All products</a>'; }
    }
    const setOpen = (open) => { panel.hidden = !open; toggle.setAttribute('aria-expanded', String(open)); if (open) fill(); };
    toggle.addEventListener('click', () => setOpen(panel.hidden));
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.shop-menu')) setOpen(false);
      if (!e.target.closest('.search')) hide();
    });
    input.addEventListener('focus', () => setOpen(false));

    const acctToggle = h.querySelector('.acct-toggle');
    const acctPanel = h.querySelector('#acct-panel');
    if (acctToggle) {
      const setAcct = (open) => { acctPanel.hidden = !open; acctToggle.setAttribute('aria-expanded', String(open)); };
      acctToggle.addEventListener('click', () => { setAcct(acctPanel.hidden); setOpen(false); });
      document.addEventListener('click', (e) => { if (!e.target.closest('.acct-menu')) setAcct(false); });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setAcct(false); });
    }
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });
  }

  /** Redirects to login if the visitor is not signed in. */
  function requireLogin(next = location.pathname.split('/').pop() + location.search) {
    if (!Session.loggedIn) {
      location.replace(`login.html?next=${encodeURIComponent(next)}`);
      return false;
    }
    return true;
  }

  function addressForm(prefix, a = {}) {
    const prov = a.province || 'ON';
    const opt = PROVINCES.map((p) => `<option ${prov === p ? 'selected' : ''}>${p}</option>`).join('');
    return `
      <div class="grid2">
        <label>Full name<input name="${prefix}.fullName" required maxlength="80" autocomplete="name" value="${esc(a.fullName || '')}"></label>
        <label>Phone (10 digits)<input name="${prefix}.phone" type="tel" required maxlength="20" autocomplete="tel" value="${esc(a.phone || '')}" placeholder="416-555-0123"></label>
      </div>
      <div class="grid-street">
        <label>Street address<input name="${prefix}.street" required maxlength="120" autocomplete="address-line1" value="${esc(a.street || '')}" placeholder="4700 Keele St"></label>
        <label>Apt / Unit <span class="muted">(optional)</span><input name="${prefix}.unit" maxlength="20" autocomplete="address-line2" value="${esc(a.unit || '')}" placeholder="Unit 12"></label>
      </div>
      <div class="grid3">
        <label>City<input name="${prefix}.city" required maxlength="60" autocomplete="address-level2" value="${esc(a.city || '')}"></label>
        <label>Province<select name="${prefix}.province" required>${opt}</select></label>
        <label>Postal code<input name="${prefix}.postalCode" required maxlength="7" autocomplete="postal-code" value="${esc(a.postalCode || '')}" placeholder="M3J 1P3"></label>
      </div>`;
  }

  function cardForm(prefix, { withCvv = true } = {}) {
    // Default to next year so the pre-selected expiry is never already in the past.
    const year = new Date().getFullYear();
    const years = Array.from({ length: 11 }, (_, i) => `<option ${i === 1 ? 'selected' : ''}>${year + i}</option>`).join('');
    const months = Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}">${String(i + 1).padStart(2, '0')}</option>`).join('');
    return `
      <label>Name on card<input name="${prefix}.cardholderName" required maxlength="80" autocomplete="cc-name"></label>
      <label>Card number<input name="${prefix}.number" required inputmode="numeric" autocomplete="cc-number" maxlength="23" placeholder="4242 4242 4242 4242"></label>
      <div class="grid3">
        <label>Expiry month<select name="${prefix}.expiryMonth" required autocomplete="cc-exp-month">${months}</select></label>
        <label>Expiry year<select name="${prefix}.expiryYear" required autocomplete="cc-exp-year">${years}</select></label>
        ${withCvv ? `<label>CVV<input name="${prefix}.cvv" required inputmode="numeric" maxlength="4" autocomplete="cc-csc" placeholder="123"></label>` : '<span></span>'}
      </div>`;
  }

  /** Reads "a.b" named inputs into a nested object, skipping disabled fieldsets. */
  function formData(form) {
    const out = {};
    for (const el of form.elements) {
      if (!el.name || el.disabled || el.closest('fieldset:disabled')) continue;
      if (el.type === 'checkbox') { set(out, el.name, el.checked); continue; }
      if (el.type === 'radio' && !el.checked) continue;
      set(out, el.name, el.value.trim());
    }
    return out;
    function set(o, path, val) {
      const keys = path.split('.');
      let cur = o;
      keys.slice(0, -1).forEach((k) => { cur[k] ??= {}; cur = cur[k]; });
      cur[keys.at(-1)] = val;
    }
  }

  function showError(el, err) {
    if (!el) return toast(err.message, 'err');
    el.hidden = false;
    el.textContent = err.message || String(err);
    el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    return undefined;
  }

  function busy(button, on, label) {
    if (!button) return;
    if (on) { button.dataset.label = button.textContent; button.textContent = label || 'Working...'; button.disabled = true; }
    else { button.textContent = button.dataset.label || button.textContent; button.disabled = false; }
  }

  /**
   * "Continue with Google" button, shown only when the server has a Google Client ID.
   * Calls onSignedIn(result) after the API accepts the Google credential, onError(err) otherwise.
   */
  async function googleButton(wrap, target, { onSignedIn, onError, text = 'continue_with' }) {
    let clientId;
    try { clientId = (await window.Api.api.get('/config', { auth: false })).googleClientId; } catch { return; }
    if (!clientId || !wrap || !target) return;
    const render = () => {
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: async ({ credential }) => {
          try {
            const result = await window.Api.api.post('/auth/google', { credential, language: window.I18N?.lang || 'en' }, { auth: false });
            await Session.start(result);
            onSignedIn(result);
          } catch (err) {
            onError(err);
          }
        },
      });
      wrap.hidden = false;
      window.google.accounts.id.renderButton(target, {
        theme: 'outline', size: 'large', shape: 'pill', width: Math.min(target.clientWidth || 360, 400), text,
      });
    };
    if (window.google?.accounts?.id) { render(); return; }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = render;
    document.head.appendChild(script);
  }

  /** Coloured pill for an order's stage (Processing, Shipped, Delivered, Cancelled ...). */
  function orderBadge(o) {
    const lc = o.lifecycle || { stage: o.status, label: o.status === 'payment_failed' ? 'Payment failed' : 'Paid' };
    const cls = { processing: 'badge-info', shipped: 'badge-info', delivered: 'badge-ok', paid: 'badge-ok', return_requested: 'badge-low', refunded: 'badge-out', cancelled: 'badge-out', payment_failed: 'badge-fail' }[lc.stage] || 'badge-ok';
    return `<span class="badge ${cls}">${esc(lc.label)}</span>`;
  }

  window.UI = {
    money, esc, qs, qsa, param, streetLine, date, dateTime, monthYear, number, isFr, describe, stars, stockBadge, toast, mountLayout, requireLogin, googleButton, orderBadge,
    addressForm, cardForm, formData, showError, busy, TAX, PROVINCES,
  };

  /** Adds a Show/Hide button to every password box, including ones added later. */
  function enhancePasswords(root = document) {
    root.querySelectorAll('input[type="password"]:not([data-eye])').forEach((input) => {
      input.dataset.eye = '1';
      const wrap = document.createElement('span');
      wrap.className = 'pw-wrap';
      input.parentNode.insertBefore(wrap, input);
      wrap.appendChild(input);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pw-eye';
      btn.setAttribute('aria-label', 'Show password');
      btn.setAttribute('aria-pressed', 'false');
      btn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
      btn.addEventListener('click', () => {
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.setAttribute('aria-pressed', String(show));
        btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
        btn.classList.toggle('on', show);
        input.focus();
      });
      wrap.appendChild(btn);
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    mountLayout();
    enhancePasswords();
    new MutationObserver(() => enhancePasswords()).observe(document.body, { childList: true, subtree: true });
  });
}());
