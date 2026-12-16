/** Product details view: description, brand, price, stock left, add to cart, reviews. */
(function () {
  const { api, Session, Cart, Options } = window.Api;
  const { qs, esc, money, stars, toast, param, date } = window.UI;
  const id = param('id');
  let item;
  let chosen = {};

  function stockLine(i) {
    if (!i.inStock) return '<p class="stock-line out">Sold out - check back soon</p>';
    if (i.lowStock) return `<p class="stock-line low">Almost gone - only ${i.quantity} left in stock</p>`;
    return `<p class="stock-line ok">In stock - ${i.quantity} available</p>`;
  }

  /** Colour swatches and storage/size buttons; the price and photo follow the choice. */
  function optionPickers() {
    return Options.groups(item).map((g) => {
      const isColour = g.values.some((v) => v.hex);
      const buttons = g.values.map((v) => {
        const on = chosen[g.name] === v.label;
        const extra = v.priceDelta ? `<span class="delta">+${money(v.priceDelta)}</span>` : '';
        return isColour
          ? `<button type="button" class="swatch" data-group="${esc(g.name)}" data-value="${esc(v.label)}" aria-pressed="${on}" title="${esc(v.label)}" aria-label="${esc(v.label)}"><i style="background:${esc(v.hex || '#ccc')}"></i></button>`
          : `<button type="button" class="opt" data-group="${esc(g.name)}" data-value="${esc(v.label)}" aria-pressed="${on}">${esc(v.label)}${extra}</button>`;
      }).join('');
      return `<div class="opt-group" role="group" aria-label="${esc(g.name)}">
        <div class="opt-label">${esc(g.name)}: <strong data-chosen="${esc(g.name)}">${esc(chosen[g.name])}</strong></div>
        <div class="opt-values">${buttons}</div>
      </div>`;
    }).join('');
  }

  function gallery() {
    const pics = [...new Set([item.imageUrl, ...(item.images || [])].filter(Boolean))];
    return `<div class="gallery">
        <img id="main-img" src="${esc(Options.resolve(item, chosen).imageUrl)}" alt="${esc(item.name)}" width="800" height="600">
      </div>
      <p class="photo-credit" id="photo-credit"></p>
      ${pics.length > 1 ? `<div class="thumbs" role="group" aria-label="More photos">${pics.map((u, i) => `<button type="button" class="thumb-btn" data-img="${esc(u)}" aria-label="Photo ${i + 1}"><img src="${esc(u)}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}`;
  }

  // Licence credits for real photos (frontend/data/photo-credits.json, built by scripts/buildCredits.js).
  let credits = {};
  const creditsReady = fetch('data/photo-credits.json').then((r) => (r.ok ? r.json() : {})).then((c) => { credits = c; }).catch(() => {});
  function showPhoto(url) {
    qs('#main-img').src = url;
    const c = credits[url];
    qs('#photo-credit').innerHTML = c
      ? `Photo: ${esc(c.author)} &middot; ${c.licenseUrl ? `<a href="${esc(c.licenseUrl)}" target="_blank" rel="noopener license">${esc(c.license)}</a>` : esc(c.license)} &middot; <a href="${esc(c.page)}" target="_blank" rel="noopener">source</a>${c.note ? ` &middot; ${esc(c.note)}` : ''}`
      : '';
  }

  function refreshChoice() {
    const r = Options.resolve(item, chosen);
    chosen = r.options;
    qs('#price').textContent = money(r.unitPrice);
    showPhoto(r.imageUrl);
    document.querySelectorAll('[data-group]').forEach((b) => b.setAttribute('aria-pressed', String(chosen[b.dataset.group] === b.dataset.value)));
    document.querySelectorAll('[data-chosen]').forEach((el) => { el.textContent = chosen[el.dataset.chosen]; });
  }

  function render() {
    document.title = `${item.name} - Stack@York`;
    chosen = Options.resolve(item, {}).options;
    const specs = Object.entries(item.specs || {});
    qs('#product').innerHTML = `
      <nav class="crumbs" aria-label="Breadcrumb"><a href="index.html">Shop</a> / <a href="index.html?category=${encodeURIComponent(item.category)}">${esc(item.category)}</a> / ${esc(item.name)}</nav>
      <div class="pdp">
        <div>${gallery()}</div>
        <div>
          <span class="brand-line muted" style="font-weight:700;text-transform:uppercase;letter-spacing:.06em;font-size:13px">${esc(item.brand)}${item.model ? ` &middot; ${esc(item.model)}` : ''}</span>
          <h1>${esc(item.name)}</h1>
          ${item.releaseDate ? `<p class="muted small" style="margin:-6px 0 6px">Released ${new Date(item.releaseDate).toLocaleDateString('en-CA', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</p>` : ''}
          ${item.reviewCount ? `<a href="#reviews">${stars(item.rating, item.reviewCount)}</a>` : '<span class="muted small">No reviews yet</span>'}
          <div class="price" id="price">${money(item.price)}</div>
          ${stockLine(item)}
          <p>${esc(item.description)}</p>
          ${optionPickers()}
          <div class="buy-row">
            <div class="qty" role="group" aria-label="Quantity">
              <button type="button" data-step="-1" aria-label="Decrease quantity">&minus;</button>
              <input id="qty" type="number" min="1" max="${item.quantity}" value="1" aria-label="Quantity" ${item.inStock ? '' : 'disabled'}>
              <button type="button" data-step="1" aria-label="Increase quantity">+</button>
            </div>
            <button class="btn btn-accent" id="add" ${item.inStock ? '' : 'disabled'}>${item.inStock ? 'Add to cart' : 'Sold out'}</button>
            <button class="btn btn-ghost wish-btn" id="wish" type="button" aria-pressed="${Session.user?.wishlist?.includes(item._id) ? 'true' : 'false'}">${Session.user?.wishlist?.includes(item._id) ? '&#9829; Saved' : '&#9825; Save to wishlist'}</button>
            <a class="btn btn-ghost" href="index.html">Continue shopping</a>
          </div>
          <div id="add-msg" class="alert alert-err" hidden></div>
          ${specs.length ? `<h3>Specifications</h3><table class="specs"><tbody>
            <tr><th>Brand</th><td>${esc(item.brand)}</td></tr>
            <tr><th>Category</th><td>${esc(item.category)}</td></tr>
            ${specs.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}
            <tr><th>SKU</th><td>${esc(item.sku)}</td></tr>
          </tbody></table>` : ''}
        </div>
      </div>`;

    qs('#product').addEventListener('click', (e) => {
      const pick = e.target.closest('[data-group]');
      if (pick) { chosen[pick.dataset.group] = pick.dataset.value; refreshChoice(); return; }
      const thumb = e.target.closest('[data-img]');
      if (thumb) {
        showPhoto(thumb.dataset.img);
        // Picking a colour's photo also picks that colour.
        const colour = Options.groups(item).find((g) => g.values.some((v) => v.imageUrl === thumb.dataset.img));
        if (colour) { chosen[colour.name] = colour.values.find((v) => v.imageUrl === thumb.dataset.img).label; refreshChoice(); showPhoto(thumb.dataset.img); }
      }
    });
    refreshChoice();
    creditsReady.then(() => showPhoto(qs('#main-img').getAttribute('src')));

    const qty = qs('#qty');
    const clamp = () => {
      let n = Math.floor(Number(qty.value) || 1);
      n = Math.max(1, Math.min(n, Math.max(item.quantity, 1)));
      qty.value = n;
      return n;
    };
    qs('.qty').addEventListener('click', (e) => {
      const b = e.target.closest('[data-step]');
      if (!b || !item.inStock) return;
      qty.value = Number(qty.value || 1) + Number(b.dataset.step);
      clamp();
    });
    qty.addEventListener('change', clamp);
    qs('#wish').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      if (!Session.loggedIn) { location.href = `login.html?next=${encodeURIComponent(`product.html?id=${item._id}`)}`; return; }
      const saved = btn.getAttribute('aria-pressed') === 'true';
      try {
        if (saved) await api.del(`/wishlist/${item._id}`); else await api.post(`/wishlist/${item._id}`);
        const { user } = await api.get('/users/me');
        Session.save({ user });
        btn.setAttribute('aria-pressed', String(!saved));
        btn.innerHTML = saved ? '&#9825; Save to wishlist' : '&#9829; Saved';
        toast(saved ? 'Removed from your wishlist' : 'Saved to your wishlist');
      } catch (err) { toast(err.message, 'err'); }
    });
    qs('#add').addEventListener('click', async () => {
      const msg = qs('#add-msg');
      msg.hidden = true;
      const n = Math.floor(Number(qty.value));
      if (!Number.isInteger(n) || n < 1) { msg.hidden = false; msg.textContent = 'Enter a quantity of at least 1'; return; }
      if (n > item.quantity) { msg.hidden = false; msg.textContent = `Only ${item.quantity} left in stock`; return; }
      try {
        await Cart.add(item, n, chosen);
        const text = Options.text(chosen);
        toast(`Added ${n} x ${item.name}${text ? ` (${text})` : ''} to your cart`);
      } catch (err) {
        msg.hidden = false;
        msg.textContent = err.message;
      }
    });
  }

  async function loadReviews() {
    const data = await api.get(`/items/${id}/reviews`, { auth: false });
    qs('#reviews').hidden = false;
    qs('#review-summary').innerHTML = data.count
      ? `<p style="font-size:18px">${stars(data.average)} <strong>${data.average}</strong> out of 5 &middot; ${data.count} review${data.count === 1 ? '' : 's'}</p>`
      : '<p class="muted">No reviews yet - be the first.</p>';
    qs('#review-list').innerHTML = data.reviews.map((r) => `
      <div class="review">
        <div>${stars(r.rating)} <strong>${esc(r.userName)}</strong> <span class="muted small">&middot; ${date(r.createdAt)}</span></div>
        ${r.comment ? `<p style="margin:6px 0 0">${esc(r.comment)}</p>` : ''}
        ${r.media?.length ? `<div class="review-media">${r.media.map((m) => (m.kind === 'video'
    ? `<video src="${esc(m.url)}" controls preload="metadata" playsinline></video>`
    : `<a href="${esc(m.url)}" target="_blank" rel="noopener"><img src="${esc(m.url)}" alt="Photo from ${esc(r.userName)}" loading="lazy"></a>`)).join('')}</div>` : ''}
      </div>`).join('');

    const wrap = qs('#review-form-wrap');
    if (!Session.loggedIn) {
      wrap.innerHTML = `<p style="margin:0"><a href="login.html?next=${encodeURIComponent(`product.html?id=${id}`)}">Sign in</a> to write a review.</p>`;
      return;
    }
    if (data.reviews.some((r) => r.userId === Session.user._id)) {
      wrap.innerHTML = '<p style="margin:0" class="muted">Thanks - you have reviewed this product.</p>';
      return;
    }
    wrap.innerHTML = `
      <form id="review-form">
        <h3>Write a review</h3>
        <fieldset class="rating-input"><legend class="muted small" style="width:100%">Your rating</legend>
          ${[5, 4, 3, 2, 1].map((n) => `<input type="radio" name="rating" id="r${n}" value="${n}" required><label for="r${n}" title="${n} star${n > 1 ? 's' : ''}">★</label>`).join('')}
        </fieldset>
        <label>Comment (optional)<textarea name="comment" maxlength="1000"></textarea></label>
        <div class="review-upload">
          <label class="btn btn-ghost btn-sm" style="margin:0">&#128247; Add photos or a video
            <input type="file" id="review-files" accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime" multiple hidden>
          </label>
          <span class="muted small">Up to 4 files &middot; photos 3 MB, videos 12 MB</span>
        </div>
        <div class="review-media" id="review-previews"></div>
        <div id="review-err" class="alert alert-err" hidden></div>
        <button class="btn" type="submit">Post review</button>
      </form>`;
    // Photos/videos are uploaded as soon as they are picked; the review sends their ids.
    const attached = [];
    const drawPreviews = () => {
      qs('#review-previews').innerHTML = attached.map((m, n) => `<span class="preview">
        ${m.kind === 'video' ? `<video src="${esc(m.url)}" muted playsinline></video>` : `<img src="${esc(m.url)}" alt="">`}
        <button type="button" class="linklike" data-unattach="${n}" aria-label="Remove file ${n + 1}">&times;</button></span>`).join('');
    };
    qs('#review-files').addEventListener('change', async (e) => {
      const err = qs('#review-err');
      err.hidden = true;
      for (const file of [...e.target.files]) {
        if (attached.length >= 4) { err.hidden = false; err.textContent = 'You can attach at most 4 photos or videos'; break; }
        const fd = new FormData();
        fd.append('file', file);
        try {
          attached.push((await api.upload('/media', fd)).media);
          drawPreviews();
        } catch (ex) { err.hidden = false; err.textContent = `${file.name}: ${ex.message}`; }
      }
      e.target.value = '';
    });
    qs('#review-previews').addEventListener('click', (e) => {
      const b = e.target.closest('[data-unattach]');
      if (b) { attached.splice(Number(b.dataset.unattach), 1); drawPreviews(); }
    });
    qs('#review-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const rating = f.rating.value;
      if (!rating) { qs('#review-err').hidden = false; qs('#review-err').textContent = 'Choose a star rating'; return; }
      try {
        await api.post(`/items/${id}/reviews`, { rating: Number(rating), comment: f.comment.value, media: attached.map((m) => m.id) });
        toast('Thanks for your review!');
        loadReviews();
      } catch (err) {
        qs('#review-err').hidden = false;
        qs('#review-err').textContent = err.message;
      }
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    if (!id) { location.replace('index.html'); return; }
    try {
      item = (await api.get(`/items/${id}`, { auth: false })).item;
      render();
      loadReviews();
    } catch (err) {
      qs('#product').innerHTML = `<div class="empty"><h2>${err.status === 404 || err.status === 400 ? 'Product not found' : 'Could not load this product'}</h2><p>${esc(err.message)}</p><a class="btn" href="index.html">Back to the shop</a></div>`;
    }
  });
}());
