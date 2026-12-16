/** Catalog view: browse all / by category / by brand, search, sort, filter. */
(function () {
  const { api, Cart } = window.Api;
  const { qs, esc, money, stars, stockBadge, toast, param } = window.UI;

  const state = {
    category: param('category') || '',
    brands: new Set((param('brand') || '').split(',').filter(Boolean)),
    q: param('q') || '',
    model: param('model') || '',
    sort: param('sort') || 'name-asc',
    minPrice: param('minPrice') || '',
    maxPrice: param('maxPrice') || '',
    inStock: param('inStock') === 'true',
    featured: param('featured') === 'true',
    page: Number(param('page')) || 1,
  };
  let lastItems = [];

  /** Small colour dots on the product card. */
  function swatches(item) {
    const colours = (item.options || []).find((g) => g.values.some((v) => v.hex));
    if (!colours || colours.values.length < 2) return '';
    const dots = colours.values.slice(0, 5).map((v) => `<i title="${esc(v.label)}" style="background:${esc(v.hex)}"></i>`).join('');
    return `<span class="dots" aria-label="${colours.values.length} colours">${dots}${colours.values.length > 5 ? `<span class="muted small">+${colours.values.length - 5}</span>` : ''}</span>`;
  }

  function card(item) {
    const isNew = item.releaseDate && (Date.now() - new Date(item.releaseDate).getTime()) < 150 * 864e5;
    const badges = [isNew ? '<span class="badge badge-new">New</span>' : '', item.featured ? '<span class="badge badge-hot">Hot</span>' : '', stockBadge(item)].join('');
    const sold = state.sort === 'popular' && item.salesCount ? `<span class="muted small">${item.salesCount.toLocaleString('en-CA')} sold</span>` : '';
    const released = state.sort === 'newest' && item.releaseDate ? `<span class="muted small">Released ${new Date(item.releaseDate).toLocaleDateString('en-CA', { month: 'short', year: 'numeric', timeZone: 'UTC' })}</span>` : '';
    return `
      <article class="product">
        <a class="img" href="product.html?id=${item._id}" aria-label="${esc(item.name)} details">
          <img src="${esc(item.imageUrl)}" alt="" loading="lazy" width="400" height="300">
          <span class="badges">${badges}</span>
        </a>
        <div class="body">
          <span class="brand-line">${esc(item.brand)} &middot; ${esc(item.category)}</span>
          <h3><a href="product.html?id=${item._id}">${esc(item.name)}</a></h3>
          ${item.reviewCount ? stars(item.rating, item.reviewCount) : '<span class="muted small">No reviews yet</span>'}
          ${swatches(item)}
          ${sold}${released}
          <div class="row">
            <span class="price">${window.Api.Options.groups(item).some((g) => g.values.some((v) => v.priceDelta)) ? '<span class="from">From</span> ' : ''}${money(item.price)}</span>
            ${item.inStock && window.Api.Options.hasChoices(item)
    ? `<a class="btn btn-sm btn-accent" href="product.html?id=${item._id}">Choose options</a>`
    : `<button class="btn btn-sm ${item.inStock ? 'btn-accent' : 'btn-ghost'}" data-add="${item._id}" ${item.inStock ? '' : 'disabled'}>${item.inStock ? 'Add to cart' : 'Sold out'}</button>`}
          </div>
        </div>
      </article>`;
  }

  function syncUrl() {
    const p = new URLSearchParams();
    if (state.category) p.set('category', state.category);
    if (state.brands.size) p.set('brand', [...state.brands].join(','));
    if (state.q) p.set('q', state.q);
    if (state.model) p.set('model', state.model);
    if (state.sort !== 'name-asc') p.set('sort', state.sort);
    if (state.minPrice) p.set('minPrice', state.minPrice);
    if (state.maxPrice) p.set('maxPrice', state.maxPrice);
    if (state.inStock) p.set('inStock', 'true');
    if (state.featured) p.set('featured', 'true');
    if (state.page > 1) p.set('page', state.page);
    history.replaceState(null, '', `${location.pathname}${p.toString() ? `?${p}` : ''}`);
  }

  async function loadCategories() {
    const { categories } = await api.get('/items/categories', { auth: false });
    const chips = [{ name: '', label: 'All' }, ...categories.map((c) => ({ name: c.name, label: c.name }))];
    qs('#cats').innerHTML = chips.map((c) => `<button type="button" class="chip" data-cat="${esc(c.name)}" aria-pressed="${state.category === c.name}">${esc(c.label)}</button>`).join('');
  }

  async function loadBrands() {
    const { brands } = await api.get(`/items/brands${state.category ? `?category=${encodeURIComponent(state.category)}` : ''}`, { auth: false });
    for (const b of [...state.brands]) if (!brands.includes(b)) state.brands.delete(b);
    qs('#brands').innerHTML = brands.length
      ? `<label class="check"><input type="checkbox" value="" data-all ${state.brands.size ? '' : 'checked'}> <strong>All brands</strong></label>${brands.map((b) => `
      <label class="check"><input type="checkbox" value="${esc(b)}" ${state.brands.has(b) ? 'checked' : ''}> ${esc(b)}</label>`).join('')}`
      : '<span class="muted small">No brands</span>';
  }

  async function loadModels() {
    const p = new URLSearchParams();
    if (state.category) p.set('category', state.category);
    if (state.brands.size) p.set('brand', [...state.brands].join(','));
    try {
      const { models } = await api.get(`/items/models?${p}`, { auth: false });
      if (state.model && !models.includes(state.model)) state.model = '';
      qs('#model').innerHTML = '<option value="">All models</option>' + models.map((m) => `<option ${m === state.model ? 'selected' : ''}>${esc(m)}</option>`).join('');
    } catch { /* optional filter */ }
  }

  async function loadFeatured() {
    if (state.q || state.category || state.brands.size || state.featured || state.maxPrice || state.minPrice) { qs('#featured-wrap').hidden = true; return; }
    try {
      const { items } = await api.get('/items?featured=true&sort=popular&limit=5', { auth: false });
      if (!items.length) return;
      qs('#featured').innerHTML = items.slice(0, 4).map(card).join('');
      const hero = qs('#hero-grid');
      if (hero) {
        hero.innerHTML = items.slice(0, 5).map((i) => `
          <div class="hero-tile">
            <a class="hero-img" href="product.html?id=${i._id}" title="${esc(i.name)}"><img src="${esc(i.imageUrl)}" alt="${esc(i.name)}"></a>
            <div class="hero-cap"><a href="product.html?id=${i._id}">${esc(i.name)}</a><a class="hero-brand" href="index.html?brand=${encodeURIComponent(i.brand)}#shop" title="All ${esc(i.brand)} products">All ${esc(i.brand)} &rarr;</a></div>
          </div>`).join('');
      }
      qs('#featured-wrap').hidden = false;
      lastItems = lastItems.concat(items);
    } catch { /* optional section */ }
  }

  /** "Shop by brand": one tile per brand with its product count and a few photos. */
  async function loadBrandGrid() {
    const wrap = qs('#brands-wrap');
    if (!wrap || state.q || state.category || state.brands.size || state.featured) return;
    try {
      const { items } = await api.get('/items?limit=100&sort=popular', { auth: false });
      const byBrand = {};
      for (const i of items) (byBrand[i.brand] ||= []).push(i);
      const brands = Object.entries(byBrand).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
      qs('#brand-grid').innerHTML = brands.map(([name, list]) => `
        <a class="brand-tile" href="index.html?brand=${encodeURIComponent(name)}#shop">
          <span class="brand-pics">${list.slice(0, 3).map((i) => `<img src="${esc(i.imageUrl)}" alt="" loading="lazy">`).join('')}</span>
          <span class="brand-name">${esc(name)}</span>
          <span class="muted small">${list.length} product${list.length === 1 ? '' : 's'} &middot; ${[...new Set(list.map((i) => i.category))].slice(0, 3).join(', ')}</span>
        </a>`).join('');
      wrap.hidden = false;
    } catch { /* optional section */ }
  }

  async function loadResults() {
    syncUrl();
    const results = qs('#results');
    results.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>';
    const p = new URLSearchParams({ sort: state.sort, page: state.page, limit: 12 });
    if (state.category) p.set('category', state.category);
    if (state.brands.size) p.set('brand', [...state.brands].join(','));
    if (state.q) p.set('q', state.q);
    if (state.model) p.set('model', state.model);
    if (state.minPrice) p.set('minPrice', state.minPrice);
    if (state.maxPrice) p.set('maxPrice', state.maxPrice);
    if (state.inStock) p.set('inStock', 'true');
    if (state.featured) p.set('featured', 'true');

    const brandName = state.brands.size === 1 ? [...state.brands][0] : '';
    qs('#heading').textContent = state.q ? `Results for "${state.q}"`
      : [brandName, state.category || (brandName ? 'products' : state.featured ? 'Hot right now' : 'All products')].filter(Boolean).join(' ');
    try {
      const data = await api.get(`/items?${p}`, { auth: false });
      lastItems = lastItems.concat(data.items);
      qs('#count').textContent = `${data.total} product${data.total === 1 ? '' : 's'}`;
      results.innerHTML = data.items.length ? data.items.map(card).join('') : `
        <div class="empty" style="grid-column:1/-1">
          <h2>No products match</h2>
          <p>Try a different search or clear some filters.</p>
          <button class="btn btn-ghost" type="button" data-clear>Clear filters</button>
        </div>`;
      qs('#pager').innerHTML = data.pages > 1 ? Array.from({ length: data.pages }, (_, i) => i + 1)
        .map((n) => `<button class="btn btn-sm ${n === data.page ? '' : 'btn-ghost'}" data-page="${n}" ${n === data.page ? 'aria-current="page"' : ''}>${n}</button>`).join('') : '';
    } catch (err) {
      results.innerHTML = `<div class="empty" style="grid-column:1/-1"><h2>Could not load products</h2><p>${esc(err.message)}</p></div>`;
    }
  }

  function bind() {
    qs('#sort').value = state.sort;
    qs('#minPrice').value = state.minPrice;
    qs('#maxPrice').value = state.maxPrice;
    qs('#inStock').checked = state.inStock;
    if (state.q || state.category || state.brands.size || state.featured || state.maxPrice || state.minPrice) {
      qs('#hero').hidden = true;
      if (location.hash === '#shop') setTimeout(() => qs('#shop').scrollIntoView(), 0);
    }

    qs('#cats').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-cat]');
      if (!b) return;
      state.category = b.dataset.cat;
      state.page = 1;
      document.querySelectorAll('[data-cat]').forEach((c) => c.setAttribute('aria-pressed', String(c === b)));
      await loadBrands();
      await loadModels();
      loadResults();
    });
    qs('#brands').addEventListener('change', (e) => {
      const all = qs('#brands [data-all]');
      if (e.target.hasAttribute('data-all')) {
        // "All brands" clears the brand filter (and can't be unticked on its own).
        state.brands.clear();
        qs('#brands').querySelectorAll('input:not([data-all])').forEach((i) => { i.checked = false; });
        e.target.checked = true;
      } else {
        if (e.target.checked) state.brands.add(e.target.value); else state.brands.delete(e.target.value);
        if (all) all.checked = state.brands.size === 0;
      }
      state.page = 1;
      loadModels().then(loadResults);
    });
    qs('#model').addEventListener('change', (e) => { state.model = e.target.value; state.page = 1; loadResults(); });
    qs('#sort').addEventListener('change', (e) => { state.sort = e.target.value; state.page = 1; loadResults(); });
    qs('#inStock').addEventListener('change', (e) => { state.inStock = e.target.checked; state.page = 1; loadResults(); });
    let t;
    ['#minPrice', '#maxPrice'].forEach((id) => qs(id).addEventListener('input', () => {
      clearTimeout(t);
      t = setTimeout(() => {
        state.minPrice = qs('#minPrice').value;
        state.maxPrice = qs('#maxPrice').value;
        if (state.minPrice && state.maxPrice && Number(state.minPrice) > Number(state.maxPrice)) {
          toast('Minimum price is higher than maximum price', 'err');
          return;
        }
        state.page = 1;
        loadResults();
      }, 400);
    }));
    const clear = () => {
      Object.assign(state, { category: '', q: '', model: '', minPrice: '', maxPrice: '', inStock: false, featured: false, page: 1 });
      state.brands.clear();
      location.href = 'index.html#shop';
    };
    qs('#clear').addEventListener('click', clear);
    qs('#pager').addEventListener('click', (e) => {
      const b = e.target.closest('[data-page]');
      if (!b) return;
      state.page = Number(b.dataset.page);
      loadResults();
      qs('#shop').scrollIntoView({ behavior: 'smooth' });
    });
    document.addEventListener('click', async (e) => {
      if (e.target.closest('[data-clear]')) return clear();
      const b = e.target.closest('[data-add]');
      if (!b) return undefined;
      const item = lastItems.find((i) => i._id === b.dataset.add);
      try {
        b.disabled = true;
        await Cart.add(item, 1);
        toast(`Added ${item.name} to your cart`);
      } catch (err) {
        toast(err.message, 'err');
      } finally {
        b.disabled = false;
      }
      return undefined;
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    bind();
    try { await loadCategories(); await loadBrands(); await loadModels(); } catch { /* shown via results */ }
    loadFeatured();
    loadBrandGrid();
    loadResults();
  });
}());
