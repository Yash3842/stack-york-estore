/** Account view: purchase history + update name, addresses and card. */
(function () {
  const { api, Session } = window.Api;
  const { qs, qsa, esc, money, date, orderBadge, addressForm, cardForm, formData, showError, busy, toast, requireLogin } = window.UI;

  async function loadOrders() {
    const el = qs('#tab-orders');
    try {
      const { orders } = await api.get('/users/me/orders');
      if (!orders.length) {
        el.innerHTML = '<div class="empty"><h2>No orders yet</h2><p>When you buy something it will show up here.</p><a class="btn btn-accent" href="index.html">Start shopping</a></div>';
        return;
      }
      el.innerHTML = orders.map((o) => `
        <article class="card order-card">
          <div class="head">
            <div><strong>Order ${esc(o.orderNumber)}</strong> ${orderBadge(o)}<br><span class="muted small">${date(o.createdAt)} &middot; ${o.items.reduce((n, l) => n + l.quantity, 0)} item(s)</span></div>
            <div class="right"><strong>${money(o.total)}</strong><br><a class="small" href="order.html?id=${o._id}">View details</a></div>
          </div>
          ${o.items.map((l) => `<div class="mini-line"><span>${l.quantity} &times; <a href="product.html?id=${l.itemId}">${esc(l.name)}</a>${l.options && Object.keys(l.options).length ? ` <span class="muted small">(${esc(Object.values(l.options).join(' · '))})</span>` : ''}</span><span>${money(l.lineTotal)}</span></div>`).join('')}
          ${o.lifecycle?.canCancel || o.lifecycle?.canReturn ? `<div class="order-actions">${o.lifecycle.canCancel ? `<a class="btn btn-sm btn-ghost" href="order.html?id=${o._id}#cancel">Cancel order</a>` : ''}${o.lifecycle.canReturn ? `<a class="btn btn-sm btn-ghost" href="order.html?id=${o._id}#return">Return items</a>` : ''}</div>` : ''}
        </article>`).join('');
    } catch (err) {
      el.innerHTML = `<div class="alert alert-err">${esc(err.message)}</div>`;
    }
  }

  async function loadProfile() {
    const el = qs('#tab-profile');
    const { user } = await api.get('/users/me');
    Session.save({ user });
    let demo = null;
    try { demo = sessionStorage.getItem('sy_demo_code'); } catch { /* ignore */ }
    renderVerify(user, demo);
    qs('#hello').textContent = `Hi, ${user.firstName}`;
    const c = user.card;
    el.innerHTML = `
      <form class="card" id="profile" novalidate style="max-width:760px">
        <h2>Personal info</h2>
        <div class="grid2">
          <label>First name<input name="firstName" required maxlength="50" value="${esc(user.firstName)}"></label>
          <label>Last name<input name="lastName" required maxlength="50" value="${esc(user.lastName)}"></label>
        </div>
        <div class="grid2">
          <label>Email ${user.emailVerified ? '<span class="badge badge-ok">Verified</span>' : '<span class="badge badge-low">Not verified</span>'}<input value="${esc(user.email)}" disabled></label>
          <label>Mobile phone (10 digits)<input name="phone" type="tel" maxlength="20" value="${esc(user.phone || '')}" placeholder="416-555-0123"></label>
        </div>

        <p class="section-title">Default shipping address</p>
        <fieldset>${addressForm('shippingAddress', user.shippingAddress || {})}</fieldset>

        <p class="section-title">Billing address</p>
        <label class="check"><input type="checkbox" id="billSame" ${!user.billingAddress || JSON.stringify(user.billingAddress) === JSON.stringify(user.shippingAddress) ? 'checked' : ''}> Same as shipping</label>
        <fieldset id="bill">${addressForm('billingAddress', user.billingAddress || {})}</fieldset>

        <p class="section-title">Saved card</p>
        ${c ? `<p>${esc(c.brand)} ending in <strong>${esc(c.last4)}</strong> &middot; ${esc(c.cardholderName)} &middot; expires ${String(c.expiryMonth).padStart(2, '0')}/${c.expiryYear}</p>` : '<p class="muted">No card saved.</p>'}
        <label class="check"><input type="checkbox" id="changeCard"> ${c ? 'Replace my saved card' : 'Add a card'}</label>
        <fieldset id="card" disabled hidden>${cardForm('card')}</fieldset>
        <p class="muted small">The CVV is only used to check the card - it is never stored.</p>
        ${c ? '<label class="check"><input type="checkbox" name="removeCard"> Remove my saved card</label>' : ''}

        <div id="err" class="alert alert-err" hidden></div>
        <button class="btn btn-accent" type="submit">Save changes</button>
      </form>`;

    const bill = qs('#bill');
    const syncBill = () => { bill.disabled = qs('#billSame').checked; bill.hidden = qs('#billSame').checked; };
    syncBill();
    qs('#billSame').addEventListener('change', syncBill);
    qs('#changeCard').addEventListener('change', (e) => { qs('#card').disabled = !e.target.checked; qs('#card').hidden = !e.target.checked; });

    qs('#profile').addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = formData(e.target);
      const body = { firstName: data.firstName, lastName: data.lastName, shippingAddress: data.shippingAddress };
      if (data.phone) body.phone = data.phone;
      body.billingAddress = qs('#billSame').checked ? data.shippingAddress : data.billingAddress;
      if (data.card) body.card = { ...data.card, expiryMonth: Number(data.card.expiryMonth), expiryYear: Number(data.card.expiryYear) };
      if (data.removeCard) body.removeCard = true;
      const btn = e.submitter;
      busy(btn, true, 'Saving...');
      try {
        const { user: updated } = await api.put('/users/me', body);
        Session.save({ user: updated });
        toast('Profile saved');
        loadProfile();
      } catch (err) {
        busy(btn, false);
        showError(qs('#err'), err);
      }
    });
  }

  /* ---------- email verification ---------- */
  function renderVerify(user, demoCode) {
    const el = qs('#verify');
    if (user.emailVerified) { el.innerHTML = ''; return; }
    el.innerHTML = `
      <div class="alert alert-warn verify-banner" role="status">
        <div><strong>Verify your email.</strong> We sent a 6-digit code to ${esc(user.email)}.
          ${demoCode ? `<br><span class="small">Demo mode (no email server configured) - your code is <span class="demo-code">${esc(demoCode)}</span></span>` : ''}</div>
        <form id="verify-form" novalidate>
          <input name="code" inputmode="numeric" maxlength="6" placeholder="123456" aria-label="6-digit code" autocomplete="one-time-code">
          <button class="btn btn-sm btn-accent" type="submit">Verify</button>
          <button class="btn btn-sm btn-ghost" type="button" id="resend">Send a new code</button>
        </form>
      </div>`;
    qs('#verify-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const { user: u } = await api.post('/auth/verify-email', { code: e.target.code.value.trim() });
        Session.save({ user: u });
        try { sessionStorage.removeItem('sy_demo_code'); } catch { /* ignore */ }
        toast('Email verified - thank you!');
        renderVerify(u);
        loadProfile();
      } catch (err) { toast(err.message, 'err'); }
    });
    qs('#resend').addEventListener('click', async () => {
      try {
        const r = await api.post('/auth/verify-email/send');
        toast('New code sent');
        renderVerify(user, r.demoCode);
      } catch (err) { toast(err.message, 'err'); }
    });
  }

  /* ---------- wishlist ---------- */
  async function loadWishlist() {
    const el = qs('#tab-wishlist');
    try {
      const { items } = await api.get('/wishlist');
      if (!items.length) {
        el.innerHTML = '<div class="empty"><h2>Your wishlist is empty</h2><p>Tap "Save to wishlist" on any product to keep it here - it stays after you sign out.</p><a class="btn btn-accent" href="index.html">Browse products</a></div>';
        return;
      }
      el.innerHTML = `<div class="grid">${items.map((i) => `
        <article class="product">
          <a class="img" href="product.html?id=${i._id}"><img src="${esc(i.imageUrl)}" alt="" loading="lazy"></a>
          <div class="body">
            <span class="brand-line">${esc(i.brand)} &middot; ${esc(i.category)}</span>
            <h3><a href="product.html?id=${i._id}">${esc(i.name)}</a></h3>
            <span class="muted small">${i.inStock ? `${i.quantity} in stock` : 'Sold out'}</span>
            <div class="row"><span class="price">${money(i.price)}</span>
              <span style="display:flex;gap:6px"><button class="btn btn-sm btn-ghost" data-unwish="${i._id}">Remove</button>
              <button class="btn btn-sm btn-accent" data-wcart="${i._id}" ${i.inStock ? '' : 'disabled'}>Add to cart</button></span></div>
          </div>
        </article>`).join('')}</div>`;
      el.onclick = async (e) => {
        const rm = e.target.closest('[data-unwish]');
        const add = e.target.closest('[data-wcart]');
        try {
          if (rm) { await api.del(`/wishlist/${rm.dataset.unwish}`); toast('Removed from wishlist'); loadWishlist(); }
          if (add) { await window.Api.Cart.add(items.find((i) => i._id === add.dataset.wcart), 1); toast('Added to cart'); }
        } catch (err) { toast(err.message, 'err'); }
      };
    } catch (err) {
      el.innerHTML = `<div class="alert alert-err">${esc(err.message)}</div>`;
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    if (!requireLogin()) return;
    const tabs = ['orders', 'wishlist', 'profile'];
    let wishLoaded = false;
    qsa('[data-tab]').forEach((t) => t.addEventListener('click', () => {
      qsa('[data-tab]').forEach((x) => x.setAttribute('aria-selected', String(x === t)));
      tabs.forEach((k) => { qs(`#tab-${k}`).hidden = t.dataset.tab !== k; });
      if (t.dataset.tab === 'wishlist' && !wishLoaded) { wishLoaded = true; loadWishlist(); }
    }));
    if (location.hash === '#profile') qs('[data-tab="profile"]').click();
    if (location.hash === '#wishlist') qs('[data-tab="wishlist"]').click();
    loadOrders();
    loadProfile().catch((err) => { qs('#tab-profile').innerHTML = `<div class="alert alert-err">${esc(err.message)}</div>`; });
  });
}());
