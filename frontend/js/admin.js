/** Administrator views: sales summary + history, inventory, inventory history, customers. */
(function () {
  const { api, Session } = window.Api;
  const { qs, qsa, esc, money, date, dateTime, formData, addressForm, cardForm, showError, busy, toast } = window.UI;
  const loaded = {};

  /* ---------- helpers ---------- */
  function dialog(title, html) {
    qs('#dlg-title').textContent = title;
    qs('#dlg-body').innerHTML = html;
    const d = qs('#dlg');
    if (!d.open) d.showModal();
    return qs('#dlg-body');
  }
  const closeDialog = () => qs('#dlg').close();
  const statusBadge = (o) => window.UI.orderBadge(typeof o === 'string' ? { status: o } : o);
  const addr = (a) => (a ? `${esc(a.fullName)}, ${esc(window.UI.streetLine(a))}, ${esc(a.city)} ${esc(a.province)} ${esc(a.postalCode)} &middot; ${esc(a.phone)}` : '<span class="muted">none</span>');

  /* ---------- overview ---------- */
  async function loadOverview() {
    const el = qs('#overview');
    const p = new URLSearchParams();
    if (qs('#sum-from').value) p.set('from', qs('#sum-from').value);
    if (qs('#sum-to').value) p.set('to', qs('#sum-to').value);
    try {
      const [s, low] = await Promise.all([api.get(`/admin/sales/summary?${p}`), api.get('/admin/items?lowStock=true&limit=50&sort=name-asc')]);
      const maxCat = Math.max(...s.byCategory.map((c) => c.revenue), 1);
      const maxDay = Math.max(...s.byDay.map((d) => d.revenue), 1);
      el.innerHTML = `
        <div class="stats">
          <div class="stat"><div class="v">${money(s.revenue)}</div><div class="k">Revenue (before tax)</div></div>
          <div class="stat"><div class="v">${s.orders}</div><div class="k">Orders</div></div>
          <div class="stat"><div class="v">${s.units}</div><div class="k">Units sold</div></div>
          <div class="stat"><div class="v">${money(s.averageOrder)}</div><div class="k">Average order</div></div>
        </div>
        <div class="panels">
          <div class="card"><h3>Revenue by category</h3>
            <div class="bars">${s.byCategory.map((c) => `<div class="bar-row"><span>${esc(c.category)}</span><div class="bar-track"><div class="bar-fill" style="width:${(c.revenue / maxCat) * 100}%"></div></div><span class="right">${money(c.revenue)}</span></div>`).join('') || '<p class="muted">No sales in this period.</p>'}</div>
          </div>
          <div class="card"><h3>Revenue by day</h3>
            ${s.byDay.length ? `<div class="spark" role="img" aria-label="Revenue by day">${s.byDay.map((d) => `<div style="height:${Math.max((d.revenue / maxDay) * 100, 2)}%" title="${d.date}: ${money(d.revenue)}"></div>`).join('')}</div>
            <div class="muted small" style="display:flex;justify-content:space-between"><span>${s.byDay[0].date}</span><span>${s.byDay.at(-1).date}</span></div>` : '<p class="muted">No sales in this period.</p>'}
          </div>
          <div class="card"><h3>Top products</h3>
            <table class="data"><thead><tr><th>Product</th><th class="num">Units</th><th class="num">Revenue</th></tr></thead><tbody>
            ${s.topProducts.map((t) => `<tr><td>${esc(t.name)}</td><td class="num">${t.units}</td><td class="num">${money(t.revenue)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">No sales yet</td></tr>'}
            </tbody></table>
          </div>
          <div class="card"><h3>Low stock (3 or fewer)</h3>
            <table class="data"><thead><tr><th>Product</th><th class="num">Left</th></tr></thead><tbody>
            ${low.items.map((i) => `<tr><td>${esc(i.name)}</td><td class="num">${i.quantity === 0 ? '<span class="badge badge-out">Sold out</span>' : i.quantity}</td></tr>`).join('') || '<tr><td colspan="2" class="muted">All products are well stocked</td></tr>'}
            </tbody></table>
          </div>
        </div>`;
    } catch (err) {
      el.innerHTML = `<div class="alert alert-err">${esc(err.message)}</div>`;
    }
  }

  /* ---------- sales ---------- */
  async function loadSalesFilters() {
    const [users, items] = await Promise.all([api.get('/admin/users?limit=100'), api.get('/admin/items?limit=100&sort=name-asc')]);
    qs('#f-customer').insertAdjacentHTML('beforeend', users.users.map((u) => `<option value="${u._id}">${esc(u.firstName)} ${esc(u.lastName)} (${esc(u.email)})</option>`).join(''));
    qs('#f-item').insertAdjacentHTML('beforeend', items.items.map((i) => `<option value="${i._id}">${esc(i.name)}</option>`).join(''));
  }

  async function loadSales(page = 1) {
    const el = qs('#sales');
    const f = formData(qs('#sales-filter'));
    const p = new URLSearchParams({ page, limit: 20 });
    Object.entries(f).forEach(([k, v]) => v && p.set(k, v));
    try {
      const data = await api.get(`/admin/sales?${p}`);
      el.innerHTML = `
        <p class="muted small">${data.total} order${data.total === 1 ? '' : 's'} &middot; click a row for details</p>
        <div class="table-wrap"><table class="data"><thead><tr><th>Order</th><th>Date</th><th>Customer</th><th>Items</th><th>Status</th><th class="num">Total</th></tr></thead><tbody>
        ${data.orders.map((o) => `<tr class="clickable" data-order="${o._id}" tabindex="0"><td>${esc(o.orderNumber)}</td><td>${date(o.createdAt)}</td><td>${esc(o.customer?.name)}<br><span class="muted small">${esc(o.customer?.email)}</span></td><td>${o.items.map((l) => `${l.quantity} &times; ${esc(l.name)}${l.options && Object.keys(l.options).length ? ` <span class="muted small">(${esc(Object.values(l.options).join(' · '))})</span>` : ''}`).join('<br>')}</td><td>${statusBadge(o)}</td><td class="num">${money(o.total)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">No orders match these filters</td></tr>'}
        </tbody></table></div>
        ${data.pages > 1 ? `<nav class="pager">${Array.from({ length: data.pages }, (_, i) => `<button class="btn btn-sm ${i + 1 === data.page ? '' : 'btn-ghost'}" data-sales-page="${i + 1}">${i + 1}</button>`).join('')}</nav>` : ''}`;
    } catch (err) {
      el.innerHTML = `<div class="alert alert-err">${esc(err.message)}</div>`;
    }
  }

  async function showOrder(id) {
    const { order: o } = await api.get(`/admin/sales/${id}`);
    dialog(`Order ${o.orderNumber}`, `
      <p>${statusBadge(o)} &middot; ${dateTime(o.createdAt)}</p>
      <p><strong>Customer:</strong> ${esc(o.customer?.name)} (${esc(o.customer?.email)})</p>
      <table class="data"><thead><tr><th>Product</th><th class="num">Price</th><th class="num">Qty</th><th class="num">Total</th></tr></thead><tbody>
      ${o.items.map((l) => `<tr><td>${esc(l.name)}<br><span class="muted small">${esc(l.brand)} &middot; ${esc(l.category)}${l.options && Object.keys(l.options).length ? ` &middot; ${esc(Object.values(l.options).join(' · '))}` : ''}</span></td><td class="num">${money(l.price)}</td><td class="num">${l.quantity}</td><td class="num">${money(l.lineTotal)}</td></tr>`).join('')}
      </tbody></table>
      <div style="margin-top:12px" class="right">Subtotal ${money(o.subtotal)} &middot; Shipping ${money(o.shippingCost)} &middot; Tax ${money(o.tax)} &middot; <strong>Total ${money(o.total)}</strong></div>
      <p><strong>Ship to:</strong> ${addr(o.shippingAddress)}</p>
      <p><strong>Bill to:</strong> ${addr(o.billingAddress)}</p>
      <p><strong>Payment:</strong> ${esc(o.payment?.brand)} ****${esc(o.payment?.last4)} ${o.payment?.authorizationId ? `&middot; ${esc(o.payment.authorizationId)}` : ''} ${o.payment?.message ? `&middot; ${esc(o.payment.message)}` : ''}</p>
      ${o.status === 'payment_failed' ? `<div class="alert alert-warn">The card was declined for this order. You can approve the payment manually - stock will be reserved again and the order marked paid.</div><div id="approve-err" class="alert alert-err" hidden></div><button class="btn btn-accent" id="approve" type="button">Approve payment</button>` : ''}
      ${o.cancellation ? `<div class="alert alert-ok"><strong>Cancelled by the customer</strong> on ${dateTime(o.cancellation.at)} - ${esc(o.cancellation.reason)}${o.cancellation.note ? ` ("${esc(o.cancellation.note)}")` : ''}. Refunded ${money(o.cancellation.refund)}; stock was put back.</div>` : ''}
      ${o.returnRequest ? `<div class="alert ${o.returnRequest.status === 'requested' ? 'alert-warn' : 'alert-ok'}"><strong>Return ${esc(o.returnRequest.rma)}</strong> requested ${dateTime(o.returnRequest.requestedAt)} - ${esc(o.returnRequest.reason)}${o.returnRequest.note ? ` ("${esc(o.returnRequest.note)}")` : ''}.${o.returnRequest.status === 'refunded' ? ` Refunded ${money(o.returnRequest.refund)} on ${dateTime(o.returnRequest.refundedAt)} by ${esc(o.returnRequest.approvedBy)}.` : ''}</div>` : ''}
      ${o.returnRequest?.status === 'requested' ? `<div id="ret-err" class="alert alert-err" hidden></div><button class="btn btn-accent" id="approve-return" type="button">Items received - refund ${money(o.returnRequest.refund)} and restock</button>` : ''}`);
    const rbtn = qs('#approve-return');
    if (rbtn) {
      rbtn.addEventListener('click', async () => {
        busy(rbtn, true, 'Refunding...');
        try {
          await api.post(`/admin/sales/${o._id}/return/approve`);
          toast(`Return ${o.returnRequest.rma} refunded`);
          closeDialog();
          loadSales();
          loaded.overview = false;
          loaded.history = false;
        } catch (err) {
          busy(rbtn, false);
          showError(qs('#ret-err'), err);
        }
      });
    }
    const btn = qs('#approve');
    if (btn) {
      btn.addEventListener('click', async () => {
        busy(btn, true, 'Approving...');
        try {
          await api.post(`/admin/sales/${o._id}/approve`);
          toast(`Order ${o.orderNumber} approved`);
          closeDialog();
          loadSales();
          loaded.overview = false;
          loaded.history = false;
        } catch (err) {
          busy(btn, false);
          showError(qs('#approve-err'), err);
        }
      });
    }
  }

  /* ---------- inventory ---------- */
  let invItems = [];
  async function loadInventory() {
    const el = qs('#inventory');
    const p = new URLSearchParams({ limit: 100, sort: 'name-asc' });
    if (qs('#inv-q').value.trim()) p.set('q', qs('#inv-q').value.trim());
    if (qs('#inv-low').checked) p.set('lowStock', 'true');
    try {
      const data = await api.get(`/admin/items?${p}`);
      invItems = data.items;
      el.innerHTML = `
        <div class="table-wrap"><table class="data"><thead><tr><th></th><th>Product</th><th>SKU</th><th class="num">Price</th><th class="num">In stock</th><th>Adjust stock</th><th></th></tr></thead><tbody>
        ${data.items.map((i) => `<tr data-item="${i._id}">
          <td><img class="thumb" src="${esc(i.imageUrl)}" alt=""></td>
          <td><strong>${esc(i.name)}</strong><br><span class="muted small">${esc(i.brand)} &middot; ${esc(i.category)}</span> ${i.featured ? '<span class="badge badge-hot">Featured</span>' : ''}</td>
          <td class="small">${esc(i.sku)}</td>
          <td class="num">${money(i.price)}</td>
          <td class="num">${i.quantity === 0 ? '<span class="badge badge-out">0</span>' : i.lowStock ? `<span class="badge badge-low">${i.quantity}</span>` : i.quantity}</td>
          <td><span class="stock-ctl"><input type="number" value="1" min="1" aria-label="Amount for ${esc(i.name)}" data-amt><button class="btn btn-sm btn-ghost" data-adj="-1" title="Remove stock">&minus;</button><button class="btn btn-sm" data-adj="1" title="Add stock">+</button></span></td>
          <td><button class="btn btn-sm btn-ghost" data-edit>Edit</button></td>
        </tr>`).join('') || '<tr><td colspan="7" class="muted">No products found</td></tr>'}
        </tbody></table></div>`;
    } catch (err) {
      el.innerHTML = `<div class="alert alert-err">${esc(err.message)}</div>`;
    }
  }

  function itemForm(i = {}) {
    const specs = Object.entries(i.specs || {}).map(([k, v]) => `${k}: ${v}`).join('\n');
    return `
      <form id="item-form" novalidate>
        <div class="grid2">
          <label>Name<input name="name" required maxlength="120" value="${esc(i.name || '')}"></label>
          <label>SKU ${i._id ? '' : '<span class="muted">(optional)</span>'}<input name="sku" maxlength="30" value="${esc(i.sku || '')}" ${i._id ? 'disabled' : ''}></label>
        </div>
        <div class="grid3">
          <label>Category<input name="category" required maxlength="60" list="cat-list" value="${esc(i.category || '')}"></label>
          <label>Brand<input name="brand" required maxlength="60" value="${esc(i.brand || '')}"></label>
          <label>Model<input name="model" maxlength="60" value="${esc(i.model || '')}"></label>
        </div>
        <datalist id="cat-list"><option>Phones</option><option>Laptops</option><option>Tablets</option><option>Audio</option><option>Wearables</option><option>Accessories</option></datalist>
        <div class="grid3">
          <label>Price (CAD)<input name="price" type="number" min="0.01" step="0.01" required value="${i.price ?? ''}"></label>
          <label>Quantity<input name="quantity" type="number" min="0" step="1" required value="${i.quantity ?? 0}"></label>
          <label class="check" style="align-self:end"><input type="checkbox" name="featured" ${i.featured ? 'checked' : ''}> Featured</label>
        </div>
        <label>Description<textarea name="description" required maxlength="2000">${esc(i.description || '')}</textarea></label>
        <label>Description (French) <span class="muted small">(optional)</span><textarea name="descriptionFr" maxlength="2000" data-no-i18n>${esc(i.descriptionFr || '')}</textarea></label>
        <label>Specs <span class="muted">(one per line, "Name: value")</span><textarea name="specsText" style="min-height:70px">${esc(specs)}</textarea></label>
        <label>Options <span class="muted">(one per line - "Colour: Black #222222, Silver #d9d6cf" or "Storage: 128 GB, 256 GB +150"; +N adds to the price)</span><textarea name="optionsText" style="min-height:70px" placeholder="Colour: Black #2a2a2b, White #f1f1ee&#10;Storage: 128 GB, 256 GB +150">${esc(optionsToText(i.options))}</textarea></label>
        <label>Main image<input type="file" id="img-file" accept="image/png,image/jpeg,image/webp,image/gif"></label>
        <input type="hidden" name="imageUrl" value="${esc(i.imageUrl || '')}">
        ${i.imageUrl ? `<img src="${esc(i.imageUrl)}" alt="" style="width:160px;border-radius:8px;margin:-4px 0 12px" id="img-preview">` : '<img alt="" style="width:160px;border-radius:8px;margin:-4px 0 12px" id="img-preview" hidden>'}
        <label>More photos <span class="muted">(gallery on the product page)</span><input type="file" id="gallery-file" accept="image/png,image/jpeg,image/webp,image/gif" multiple></label>
        <div class="thumbs" id="gallery-list" style="margin:-4px 0 12px"></div>
        <div id="item-err" class="alert alert-err" hidden></div>
        <button class="btn btn-accent" type="submit">${i._id ? 'Save changes' : 'Add product'}</button>
      </form>`;
  }

  /** Options <-> the text box format ("Colour: Black #222222, Silver" / "Storage: 128 GB, 256 GB +150"). */
  function optionsToText(groups = []) {
    return (groups || []).map((g) => `${g.name}: ${g.values.map((v) => [v.label, v.hex, v.priceDelta ? `+${v.priceDelta}` : ''].filter(Boolean).join(' ')).join(', ')}`).join('\n');
  }

  function textToOptions(text, old = []) {
    const groups = [];
    for (const raw of String(text || '').split('\n')) {
      const line = raw.trim();
      if (!line) continue;
      const at = line.indexOf(':');
      if (at < 1) throw new Error(`Options: "${line}" needs a name, e.g. "Colour: Black, White"`);
      const name = line.slice(0, at).trim();
      const before = (old || []).find((g) => g.name === name);
      const values = line.slice(at + 1).split(',').map((part) => {
        let label = part.trim();
        const value = {};
        const hex = label.match(/#[0-9a-f]{6}\b/i);
        if (hex) { value.hex = hex[0]; label = label.replace(hex[0], ''); }
        const plus = label.match(/\+\s*\$?(\d+(?:\.\d+)?)/);
        if (plus) { value.priceDelta = Number(plus[1]); label = label.replace(plus[0], ''); }
        value.label = label.replace(/\s+/g, ' ').trim();
        const prev = before?.values.find((v) => v.label === value.label);
        if (prev?.imageUrl) value.imageUrl = prev.imageUrl; // keep the colour's photo
        return value;
      }).filter((v) => v.label);
      groups.push({ name, values });
    }
    return groups;
  }

  function openItemForm(item) {
    const body = dialog(item ? `Edit ${item.name}` : 'Add a product', itemForm(item || {}));
    const form = qs('#item-form', body);
    let gallery = [...(item?.images || [])];
    const drawGallery = () => {
      qs('#gallery-list', body).innerHTML = gallery.map((u, n) => `
        <span style="position:relative"><img src="${esc(u)}" alt="" style="width:76px;aspect-ratio:4/3;object-fit:cover;border-radius:8px">
        <button type="button" class="linklike" data-drop="${n}" aria-label="Remove photo ${n + 1}" style="position:absolute;top:-6px;right:-6px;background:#fff;border-radius:50%;width:22px;height:22px;box-shadow:var(--shadow)">&times;</button></span>`).join('')
        || '<span class="muted small">No extra photos</span>';
    };
    drawGallery();
    qs('#gallery-list', body).addEventListener('click', (e) => {
      const b = e.target.closest('[data-drop]');
      if (b) { gallery.splice(Number(b.dataset.drop), 1); drawGallery(); }
    });
    qs('#gallery-file', body).addEventListener('change', async (e) => {
      for (const file of [...e.target.files].slice(0, 12 - gallery.length)) {
        const fd = new FormData();
        fd.append('image', file);
        try {
          const { imageUrl } = await api.upload('/admin/uploads', fd);
          gallery.push(imageUrl);
          drawGallery();
        } catch (err) { showError(qs('#item-err', body), err); }
      }
      e.target.value = '';
    });
    qs('#img-file', body).addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const fd = new FormData();
      fd.append('image', file);
      try {
        const { imageUrl } = await api.upload('/admin/uploads', fd);
        form.imageUrl.value = imageUrl;
        const prev = qs('#img-preview', body);
        prev.src = imageUrl;
        prev.hidden = false;
        toast('Image uploaded');
      } catch (err) { showError(qs('#item-err', body), err); }
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const d = formData(form);
      const specs = {};
      (d.specsText || '').split('\n').forEach((line) => {
        const at = line.indexOf(':');
        if (at > 0) specs[line.slice(0, at).trim()] = line.slice(at + 1).trim();
      });
      let options;
      try { options = textToOptions(d.optionsText, item?.options); } catch (err) { showError(qs('#item-err', body), err); return; }
      const payload = {
        options, images: gallery,
        name: d.name, category: d.category, brand: d.brand, model: d.model, description: d.description, descriptionFr: d.descriptionFr || '',
        price: d.price === '' ? undefined : Number(d.price), quantity: d.quantity === '' ? undefined : Number(d.quantity),
        featured: !!d.featured, specs, imageUrl: d.imageUrl || undefined,
      };
      if (!item && d.sku) payload.sku = d.sku;
      const btn = e.submitter;
      busy(btn, true, 'Saving...');
      try {
        if (item) await api.put(`/admin/items/${item._id}`, payload);
        else await api.post('/admin/items', payload);
        closeDialog();
        toast(item ? 'Product updated' : 'Product added');
        loadInventory();
        loaded.history = false;
      } catch (err) {
        busy(btn, false);
        showError(qs('#item-err', body), err);
      }
    });
  }

  /* ---------- inventory history ---------- */
  async function loadHistory(page = 1) {
    const el = qs('#history');
    try {
      const data = await api.get(`/admin/inventory/history?limit=30&page=${page}`);
      const label = { created: 'New product', sale: 'Sale', restock: 'Restock', adjustment: 'Adjustment' };
      el.innerHTML = `
        <div class="table-wrap"><table class="data"><thead><tr><th>When</th><th>Product</th><th>Reason</th><th class="num">Change</th><th class="num">Stock after</th><th>By</th><th>Note</th></tr></thead><tbody>
        ${data.entries.map((e) => `<tr><td class="small">${dateTime(e.createdAt)}</td><td>${esc(e.itemName)}</td><td>${label[e.reason] || esc(e.reason)}</td><td class="num" style="color:${e.change < 0 ? 'var(--err)' : 'var(--ok)'}">${e.change > 0 ? '+' : ''}${e.change}</td><td class="num">${e.quantityAfter}</td><td class="small">${esc(e.by)}</td><td class="small">${esc(e.note || '')}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">No stock changes yet</td></tr>'}
        </tbody></table></div>
        ${data.pages > 1 ? `<nav class="pager">${Array.from({ length: Math.min(data.pages, 20) }, (_, i) => `<button class="btn btn-sm ${i + 1 === data.page ? '' : 'btn-ghost'}" data-hist-page="${i + 1}">${i + 1}</button>`).join('')}</nav>` : ''}`;
    } catch (err) {
      el.innerHTML = `<div class="alert alert-err">${esc(err.message)}</div>`;
    }
  }

  /* ---------- customers ---------- */
  async function loadCustomers() {
    const el = qs('#customers');
    const q = qs('#cust-q').value.trim();
    try {
      const data = await api.get(`/admin/users?limit=100${q ? `&q=${encodeURIComponent(q)}` : ''}`);
      el.innerHTML = `
        <div class="table-wrap"><table class="data"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>City</th><th>Card on file</th><th>Joined</th></tr></thead><tbody>
        ${data.users.map((u) => `<tr class="clickable" data-user="${u._id}" tabindex="0"><td><strong>${esc(u.firstName)} ${esc(u.lastName)}</strong></td><td>${esc(u.email)}</td><td>${u.role === 'admin' ? '<span class="badge badge-hot">Admin</span>' : 'Customer'}</td><td>${esc(u.shippingAddress?.city || '-')}</td><td>${u.card ? `${esc(u.card.brand)} ****${esc(u.card.last4)}` : '-'}</td><td>${date(u.createdAt)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">No customers found</td></tr>'}
        </tbody></table></div>`;
    } catch (err) {
      el.innerHTML = `<div class="alert alert-err">${esc(err.message)}</div>`;
    }
  }

  async function showCustomer(id) {
    const { user: u, orders } = await api.get(`/admin/users/${id}`);
    const body = dialog(`${u.firstName} ${u.lastName}`, `
      <form id="user-form" novalidate>
        <div class="grid2">
          <label>First name<input name="firstName" required value="${esc(u.firstName)}"></label>
          <label>Last name<input name="lastName" required value="${esc(u.lastName)}"></label>
        </div>
        <label>Email<input value="${esc(u.email)}" disabled></label>
        <p class="section-title">Shipping address</p>
        <fieldset>${addressForm('shippingAddress', u.shippingAddress || {})}</fieldset>
        <p class="section-title">Billing address</p>
        <fieldset>${addressForm('billingAddress', u.billingAddress || u.shippingAddress || {})}</fieldset>
        <p class="section-title">Card on file</p>
        <p>${u.card ? `${esc(u.card.brand)} ending ${esc(u.card.last4)} &middot; exp ${u.card.expiryMonth}/${u.card.expiryYear}` : 'None'}</p>
        <label class="check"><input type="checkbox" id="u-card"> Replace card</label>
        <fieldset id="u-card-fs" disabled hidden>${cardForm('card', { withCvv: false })}</fieldset>
        <div id="user-err" class="alert alert-err" hidden></div>
        <button class="btn btn-accent" type="submit">Save customer</button>
      </form>
      <p class="section-title">Purchase history (${orders.length})</p>
      ${orders.map((o) => `<div class="mini-line"><span>${date(o.createdAt)} &middot; ${esc(o.orderNumber)} &middot; ${o.items.map((l) => `${l.quantity}&times; ${esc(l.name)}`).join(', ')}</span><strong>${money(o.total)}</strong></div>`).join('') || '<p class="muted">No orders yet.</p>'}`);
    qs('#u-card', body).addEventListener('change', (e) => { qs('#u-card-fs', body).disabled = !e.target.checked; qs('#u-card-fs', body).hidden = !e.target.checked; });
    const form = qs('#user-form', body);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const d = formData(form);
      if (d.card) d.card = { ...d.card, expiryMonth: Number(d.card.expiryMonth), expiryYear: Number(d.card.expiryYear) };
      const btn = e.submitter;
      busy(btn, true, 'Saving...');
      try {
        await api.put(`/admin/users/${u._id}`, d);
        closeDialog();
        toast('Customer updated');
        loadCustomers();
      } catch (err) {
        busy(btn, false);
        showError(qs('#user-err', body), err);
      }
    });
  }

  /* ---------- wiring ---------- */
  const loaders = {
    overview: loadOverview,
    sales: async () => { await loadSalesFilters(); await loadSales(); },
    inventory: loadInventory,
    history: () => loadHistory(),
    customers: loadCustomers,
  };

  function openTab(name) {
    qsa('[data-tab]').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === name)));
    Object.keys(loaders).forEach((k) => { qs(`#tab-${k}`).hidden = k !== name; });
    if (!loaded[name]) { loaded[name] = true; loaders[name](); }
    history.replaceState(null, '', `#${name}`);
  }

  document.addEventListener('DOMContentLoaded', async () => {
    if (!Session.loggedIn) { location.replace('login.html?next=admin.html'); return; }
    try {
      const { user } = await api.get('/users/me');
      if (user.role !== 'admin') { qs('#main').innerHTML = '<div class="empty"><h2>Administrators only</h2><p>Your account does not have access to this page.</p><a class="btn" href="index.html">Back to the shop</a></div>'; return; }
      qs('#who').textContent = `Signed in as ${user.email}`;
    } catch { location.replace('login.html?next=admin.html'); return; }

    qsa('[data-tab]').forEach((t) => t.addEventListener('click', () => openTab(t.dataset.tab)));
    openTab(loaders[location.hash.slice(1)] ? location.hash.slice(1) : 'overview');

    qs('#sum-apply').addEventListener('click', loadOverview);
    qs('#sum-print').addEventListener('click', () => window.print());
    qs('#sales-filter').addEventListener('submit', (e) => { e.preventDefault(); loadSales(); });
    qs('#sales-filter').addEventListener('reset', () => setTimeout(() => loadSales(), 0));
    let t;
    qs('#inv-q').addEventListener('input', () => { clearTimeout(t); t = setTimeout(loadInventory, 300); });
    qs('#inv-low').addEventListener('change', loadInventory);
    qs('#inv-new').addEventListener('click', () => openItemForm(null));
    qs('#cust-q').addEventListener('input', () => { clearTimeout(t); t = setTimeout(loadCustomers, 300); });

    document.addEventListener('click', async (e) => {
      const salesPage = e.target.closest('[data-sales-page]');
      if (salesPage) return loadSales(Number(salesPage.dataset.salesPage));
      const histPage = e.target.closest('[data-hist-page]');
      if (histPage) return loadHistory(Number(histPage.dataset.histPage));
      const orderRow = e.target.closest('[data-order]');
      if (orderRow) return showOrder(orderRow.dataset.order).catch((err) => toast(err.message, 'err'));
      const userRow = e.target.closest('[data-user]');
      if (userRow) return showCustomer(userRow.dataset.user).catch((err) => toast(err.message, 'err'));
      const row = e.target.closest('[data-item]');
      if (!row) return undefined;
      const item = invItems.find((i) => i._id === row.dataset.item);
      if (e.target.closest('[data-edit]')) return openItemForm(item);
      const adj = e.target.closest('[data-adj]');
      if (adj) {
        const amt = Math.floor(Number(qs('[data-amt]', row).value));
        if (!Number.isInteger(amt) || amt < 1) return toast('Enter an amount of at least 1', 'err');
        try {
          await api.patch(`/admin/items/${item._id}/stock`, { change: amt * Number(adj.dataset.adj) });
          toast(`${item.name}: stock ${adj.dataset.adj === '1' ? '+' : '-'}${amt}`);
          loaded.history = false;
          loaded.overview = false;
          loadInventory();
        } catch (err) { toast(err.message, 'err'); }
      }
      return undefined;
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.target.matches('[data-order]') || e.target.matches('[data-user]'))) e.target.click();
    });
  });
}());
