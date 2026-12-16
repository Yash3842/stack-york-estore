/**
 * Checkout view.
 *  - Not signed in: sign in or create an account (cart is kept and merged).
 *  - Signed in: use saved shipping/card or enter temporary ones, confirm order.
 *  - Payment denied: show "Credit Card Authorization Failed." with Try again / Cancel.
 */
(function () {
  const { api, Session, Cart } = window.Api;
  const { qs, esc, money, toast, addressForm, cardForm, formData, busy, TAX } = window.UI;
  const root = () => qs('#checkout');
  let user;
  let cart;

  function guestView() {
    root().innerHTML = `
      <div class="two-col">
        <section class="card">
          <div class="step"><span class="n">1</span><h2 style="margin:0">Sign in to check out</h2></div>
          <p class="muted">Your cart is saved - it moves to your account as soon as you sign in.</p>
          <div id="google-wrap" hidden><div id="google-btn" class="google-btn"></div><div class="divider">or sign in with your email</div></div>
          <form id="login" novalidate>
            <label>Email<input name="email" type="email" required autocomplete="email"></label>
            <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
            <div id="login-err" class="alert alert-err" hidden></div>
            <button class="btn btn-accent" type="submit">Sign in and continue</button>
          </form>
          <p class="section-title">New here?</p>
          <p>Create an account with your shipping and billing details, then come straight back here.</p>
          <a class="btn btn-ghost" href="register.html?next=checkout.html">Create an account</a>
        </section>
        <aside class="card summary" id="summary"></aside>
      </div>`;
    renderSummary();
    window.UI.googleButton(qs('#google-wrap'), qs('#google-btn'), {
      onSignedIn: (result) => {
        toast(result.created ? 'Account created with Google - your cart is ready' : 'Signed in - your cart is ready');
        init();
      },
      onError: (err) => { qs('#login-err').hidden = false; qs('#login-err').textContent = err.message; },
    });
    qs('#login').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = e.submitter;
      busy(btn, true, 'Signing in...');
      try {
        await Session.start(await api.post('/auth/login', formData(e.target), { auth: false }));
        toast('Signed in - your cart is ready');
        init();
      } catch (err) {
        qs('#login-err').hidden = false;
        qs('#login-err').textContent = err.message;
        busy(btn, false);
      }
    });
  }

  const addrText = (a) => `${esc(a.fullName)}<br>${esc(window.UI.streetLine(a))}<br>${esc(a.city)}, ${esc(a.province)} ${esc(a.postalCode)}<br>${esc(a.phone)}`;

  function memberView() {
    const savedAddr = user.shippingAddress;
    const savedCard = user.card;
    root().innerHTML = `
      <div id="failed"></div>
      <div class="two-col">
        <form class="card" id="form" novalidate>
          <div class="step"><span class="n">1</span><h2 style="margin:0">Shipping address</h2></div>
          ${savedAddr ? `
            <label class="choice"><input type="radio" name="shipChoice" value="saved" checked> <span><strong>Use my saved address</strong><span class="saved"><br>${addrText(savedAddr)}</span></span></label>
            <label class="choice"><input type="radio" name="shipChoice" value="new"> <strong>Ship to a different address</strong></label>` : ''}
          <fieldset id="ship-new" ${savedAddr ? 'disabled hidden' : ''}>${addressForm('shippingAddress')}</fieldset>

          <div class="step" style="margin-top:22px"><span class="n">2</span><h2 style="margin:0">Payment</h2></div>
          ${savedCard ? `
            <label class="choice"><input type="radio" name="cardChoice" value="saved" checked> <span><strong>${esc(savedCard.brand)} ending in ${esc(savedCard.last4)}</strong><span class="saved"><br>${esc(savedCard.cardholderName)} &middot; expires ${String(savedCard.expiryMonth).padStart(2, '0')}/${savedCard.expiryYear}</span></span></label>
            <fieldset id="card-saved"><label style="max-width:160px">CVV<input name="savedCvv" inputmode="numeric" maxlength="4" required autocomplete="cc-csc" placeholder="123"></label></fieldset>
            <label class="choice"><input type="radio" name="cardChoice" value="new"> <strong>Use a different card</strong></label>` : ''}
          <fieldset id="card-new" ${savedCard ? 'disabled hidden' : ''}>${cardForm('card')}</fieldset>

          <details style="margin:6px 0 14px"><summary class="small" style="cursor:pointer;font-weight:600">Billing address</summary>
            <label class="check" style="margin-top:10px"><input type="checkbox" id="billSame" checked> Same as shipping address</label>
            <fieldset id="bill-new" disabled hidden>${addressForm('billingAddress', user.billingAddress || {})}</fieldset>
          </details>

          <label class="check"><input type="checkbox" name="saveToProfile"> Save these details to my profile for next time</label>
          <div id="err" class="alert alert-err" hidden></div>
          <button class="btn btn-accent btn-block" type="submit" id="confirm">Confirm order</button>
          <p class="muted small" style="margin:10px 0 0">Demo store: no real payment is taken. Test card: 4242 4242 4242 4242, any future expiry, any 3-digit CVV.</p>
        </form>
        <aside class="card summary" id="summary"></aside>
      </div>`;

    const toggle = (name, fs, val) => {
      root().querySelectorAll(`[name="${name}"]`).forEach((r) => r.addEventListener('change', () => {
        const isNew = qs(`[name="${name}"]:checked`).value === val;
        qs(fs).disabled = !isNew;
        qs(fs).hidden = !isNew;
        if (name === 'cardChoice') { qs('#card-saved').disabled = isNew; qs('#card-saved').hidden = isNew; }
        if (name === 'shipChoice') renderSummary();
      }));
    };
    toggle('shipChoice', '#ship-new', 'new');
    toggle('cardChoice', '#card-new', 'new');
    qs('#billSame').addEventListener('change', (e) => { qs('#bill-new').disabled = e.target.checked; qs('#bill-new').hidden = e.target.checked; });
    qs('#ship-new').addEventListener('change', renderSummary);
    qs('#form').addEventListener('submit', submit);
    renderSummary();
  }

  function currentProvince() {
    const useSaved = qs('[name="shipChoice"]:checked')?.value === 'saved';
    if (useSaved && user?.shippingAddress) return user.shippingAddress.province;
    return qs('[name="shippingAddress.province"]')?.value || 'ON';
  }

  function renderSummary() {
    const el = qs('#summary');
    if (!el || !cart) return;
    const shipping = cart.subtotal >= 100 ? 0 : 9.99;
    const prov = user ? currentProvince() : null;
    const tax = prov ? Math.round((cart.subtotal + shipping) * TAX[prov] * 100) / 100 : null;
    el.innerHTML = `
      <h2>Order summary</h2>
      ${cart.items.map((l) => `<div class="mini-line"><span>${l.quantity} &times; ${esc(l.item.name)}${l.options && Object.keys(l.options).length ? ` <span class="muted small">(${esc(Object.values(l.options).join(' · '))})</span>` : ''}</span><span>${money(l.lineTotal)}</span></div>`).join('')}
      <div class="line" style="border-top:1px solid var(--line);margin-top:8px;padding-top:10px"><span>Subtotal</span><span>${money(cart.subtotal)}</span></div>
      <div class="line"><span>Shipping</span><span>${shipping ? money(shipping) : 'Free'}</span></div>
      <div class="line"><span>Tax${prov ? ` (${prov})` : ''}</span><span>${tax === null ? '-' : money(tax)}</span></div>
      <div class="line total"><span>Total</span><span>${money(cart.subtotal + shipping + (tax || 0))}</span></div>
      <a class="small" href="cart.html">Edit cart</a>`;
  }

  function buildBody() {
    const data = formData(qs('#form'));
    const body = { saveToProfile: !!data.saveToProfile };
    if (qs('[name="shipChoice"]:checked')?.value === 'saved') body.useSavedShipping = true;
    else body.shippingAddress = data.shippingAddress;
    if (qs('[name="cardChoice"]:checked')?.value === 'saved') {
      body.useSavedCard = true;
      body.card = { cvv: data.savedCvv };
    } else {
      body.card = { ...data.card, expiryMonth: Number(data.card?.expiryMonth), expiryYear: Number(data.card?.expiryYear) };
    }
    if (!qs('#billSame').checked) body.billingAddress = data.billingAddress;
    return body;
  }

  async function submit(e) {
    e.preventDefault();
    const btn = qs('#confirm');
    const errEl = qs('#err');
    errEl.hidden = true;
    qs('#failed').innerHTML = '';
    busy(btn, true, 'Processing payment...');
    try {
      const { order } = await api.post('/orders/checkout', buildBody());
      Cart.setCount(0);
      location.href = `order.html?id=${order._id}&new=1`;
    } catch (err) {
      busy(btn, false);
      if (err.status === 402) return showDenied(err.message);
      if (err.status === 409 && err.details?.problems) {
        errEl.hidden = false;
        errEl.innerHTML = `${esc(err.message)}<ul>${err.details.problems.map((p) => `<li>${esc(p.name)}: you asked for ${p.requested}, only ${p.available} left</li>`).join('')}</ul><a href="cart.html">Update your cart</a>`;
        return undefined;
      }
      if (err.status === 401) { location.href = 'login.html?next=checkout.html'; return undefined; }
      errEl.hidden = false;
      errEl.textContent = err.message;
      errEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    return undefined;
  }

  function showDenied(message) {
    qs('#failed').innerHTML = `
      <div class="pay-failed" role="alert" tabindex="-1" id="denied">
        <h2>${esc(message || 'Credit Card Authorization Failed.')}</h2>
        <p style="margin:0 0 12px">Your card was not charged and your cart is unchanged. You can check your card details and try again, or cancel.</p>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <button class="btn" type="button" id="retry">Try again</button>
          <a class="btn btn-ghost" href="cart.html">Cancel and return to cart</a>
        </div>
      </div>`;
    const box = qs('#denied');
    box.focus();
    box.scrollIntoView({ block: 'start', behavior: 'smooth' });
    qs('#retry').addEventListener('click', () => qs('#form').requestSubmit());
  }

  async function init() {
    try {
      cart = await Cart.get();
    } catch (err) {
      root().innerHTML = `<div class="empty"><h2>Could not load your cart</h2><p>${esc(err.message)}</p></div>`;
      return;
    }
    if (!cart.items.length) {
      root().innerHTML = '<div class="empty"><h2>Your cart is empty</h2><p>Add something before checking out.</p><a class="btn btn-accent" href="index.html">Go shopping</a></div>';
      return;
    }
    if (cart.hasStockProblems) {
      root().innerHTML = '<div class="empty"><h2>Some items are low on stock</h2><p>Please adjust quantities in your cart before checking out.</p><a class="btn" href="cart.html">Back to cart</a></div>';
      return;
    }
    if (!Session.loggedIn) { user = null; guestView(); return; }
    try {
      user = (await api.get('/users/me')).user;
      Session.save({ user });
      memberView();
    } catch {
      guestView();
    }
  }

  document.addEventListener('DOMContentLoaded', init);
}());
