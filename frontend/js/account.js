/** Account view: purchase history + update name, addresses and card. */
(function () {
  const { api, Session } = window.Api;
  const { qs, qsa, esc, money, date, addressForm, cardForm, formData, showError, busy, toast, requireLogin } = window.UI;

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
            <div><strong>Order ${esc(o.orderNumber)}</strong><br><span class="muted small">${date(o.createdAt)} &middot; ${o.items.reduce((n, l) => n + l.quantity, 0)} item(s)</span></div>
            <div class="right"><strong>${money(o.total)}</strong><br><a class="small" href="order.html?id=${o._id}">View details</a></div>
          </div>
          ${o.items.map((l) => `<div class="mini-line"><span>${l.quantity} &times; <a href="product.html?id=${l.itemId}">${esc(l.name)}</a></span><span>${money(l.lineTotal)}</span></div>`).join('')}
        </article>`).join('');
    } catch (err) {
      el.innerHTML = `<div class="alert alert-err">${esc(err.message)}</div>`;
    }
  }

  async function loadProfile() {
    const el = qs('#tab-profile');
    const { user } = await api.get('/users/me');
    Session.save({ user });
    qs('#hello').textContent = `Hi, ${user.firstName}`;
    const c = user.card;
    el.innerHTML = `
      <form class="card" id="profile" novalidate style="max-width:760px">
        <h2>Personal info</h2>
        <div class="grid2">
          <label>First name<input name="firstName" required maxlength="50" value="${esc(user.firstName)}"></label>
          <label>Last name<input name="lastName" required maxlength="50" value="${esc(user.lastName)}"></label>
        </div>
        <label>Email<input value="${esc(user.email)}" disabled></label>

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

  document.addEventListener('DOMContentLoaded', () => {
    if (!requireLogin()) return;
    qsa('[data-tab]').forEach((t) => t.addEventListener('click', () => {
      qsa('[data-tab]').forEach((x) => x.setAttribute('aria-selected', String(x === t)));
      qs('#tab-orders').hidden = t.dataset.tab !== 'orders';
      qs('#tab-profile').hidden = t.dataset.tab !== 'profile';
    }));
    if (location.hash === '#profile') qs('[data-tab="profile"]').click();
    loadOrders();
    loadProfile().catch((err) => { qs('#tab-profile').innerHTML = `<div class="alert alert-err">${esc(err.message)}</div>`; });
  });
}());
