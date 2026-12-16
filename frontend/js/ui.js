/**
 * Shared view helpers: header/footer, toasts, formatting and small components.
 */
(function () {
  const { Session, Cart } = window.Api;

  const money = (n) => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n || 0);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const qs = (sel, root = document) => root.querySelector(sel);
  const qsa = (sel, root = document) => [...root.querySelectorAll(sel)];
  const param = (k) => new URLSearchParams(location.search).get(k);
  const date = (d) => new Date(d).toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' });
  const dateTime = (d) => new Date(d).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' });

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
          <span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span>
          <span>Stack<b>@</b>York</span>
        </a>
        <form class="search" action="index.html" role="search">
          <input type="search" name="q" placeholder="Search phones, laptops, brands..." aria-label="Search products" value="${esc(param('q') || '')}">
          <button type="submit" aria-label="Search"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg></button>
        </form>
        <nav class="nav" aria-label="Main">
          ${link('index.html', 'Shop')}
          ${user ? link('account.html', `Hi, ${esc(user.firstName)}`) : link('login.html', 'Sign in')}
          ${user?.role === 'admin' ? link('admin.html', 'Admin') : ''}
          ${user ? '<button type="button" class="linklike" data-logout>Sign out</button>' : link('register.html', 'Register')}
          <a href="cart.html" class="cart-link ${page === 'cart.html' ? 'active' : ''}" aria-label="Shopping cart">
            Cart <span class="count" data-cart-count hidden>0</span>
          </a>
        </nav>
      </div>`;
  }

  function footer() {
    return `<div class="foot-inner">
      <div><strong>Stack@York</strong> &middot; Electronics e-store &middot; EECS 4413 team project</div>
      <div class="muted">Free shipping over $100 &middot; Prices in CAD &middot; Demo store - no real payments &middot; <a href="privacy.html">Privacy</a> &middot; <a href="terms.html">Terms</a></div>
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
    qs('[data-logout]')?.addEventListener('click', async () => {
      await Session.logout();
      toast('You are signed out');
      setTimeout(() => { location.href = 'index.html'; }, 400);
    });
    Cart.refreshCount();
    window.addEventListener('session-expired', () => {
      h.innerHTML = header();
      Cart.refreshCount();
    });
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
            const result = await window.Api.api.post('/auth/google', { credential }, { auth: false });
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

  window.UI = {
    money, esc, qs, qsa, param, streetLine, date, dateTime, stars, stockBadge, toast, mountLayout, requireLogin, googleButton,
    addressForm, cardForm, formData, showError, busy, TAX, PROVINCES,
  };

  document.addEventListener('DOMContentLoaded', mountLayout);
}());
