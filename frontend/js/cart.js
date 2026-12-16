/** Shopping cart view: change quantities, remove, live total, continue shopping, checkout. */
(function () {
  const { Cart, Session, Options } = window.Api;
  const { qs, esc, money, toast } = window.UI;
  let cart;

  function render() {
    Cart.setCount(cart.itemCount);
    const root = qs('#cart');
    if (!cart.items.length) {
      root.innerHTML = `<div class="empty"><h2>Your cart is empty</h2><p>Find something you like and it will show up here.</p><a class="btn btn-accent" href="index.html">Start shopping</a></div>`;
      return;
    }
    const shipping = cart.subtotal >= 100 ? 0 : 9.99;
    root.innerHTML = `
      <div class="two-col">
        <section class="card" aria-label="Items in your cart">
          ${cart.hasStockProblems ? '<div class="alert alert-warn">Some items have less stock than you asked for. Lower the quantity to continue.</div>' : ''}
          ${cart.items.map((l) => `
            <div class="cart-line ${l.exceedsStock ? 'problem' : ''}" data-key="${esc(l.key)}">
              <a href="product.html?id=${l.item._id}"><img src="${esc(l.imageUrl || l.item.imageUrl)}" alt="" width="96" height="72"></a>
              <div class="meta">
                <h3><a href="product.html?id=${l.item._id}">${esc(l.item.name)}</a></h3>
                ${l.optionText ? `<span class="options-line">${esc(l.optionText)}</span>` : ''}
                <span class="muted small">${money(l.unitPrice ?? l.item.price)} each &middot; ${l.item.quantity > 0 ? `${l.item.quantity} in stock` : 'Sold out'}</span>
                ${l.exceedsStock ? `<span class="badge badge-low">Only ${l.item.quantity} left - reduce quantity</span>` : ''}
                <div class="controls">
                  <div class="qty" role="group" aria-label="Quantity for ${esc(l.item.name)}">
                    <button type="button" data-step="-1" aria-label="Decrease">&minus;</button>
                    <input type="number" min="1" max="99" value="${l.quantity}" aria-label="Quantity" data-qty>
                    <button type="button" data-step="1" aria-label="Increase" ${l.quantity >= l.item.quantity ? 'disabled' : ''}>+</button>
                  </div>
                  ${Options.hasChoices(l.item) ? '<button class="linklike" type="button" data-edit>Edit</button>' : ''}
                  <button class="linklike" type="button" data-remove>Remove</button>
                </div>
                <div class="line-edit" hidden></div>
              </div>
              <div class="line-total">${money(l.lineTotal)}</div>
            </div>`).join('')}
          <div style="margin-top:16px"><a class="btn btn-ghost" href="index.html">&larr; Continue shopping</a></div>
        </section>
        <aside class="card summary" aria-label="Order summary">
          <h2>Summary</h2>
          <div class="line"><span>Items (${cart.itemCount})</span><span>${money(cart.subtotal)}</span></div>
          <div class="line"><span>Shipping</span><span>${shipping ? money(shipping) : 'Free'}</span></div>
          <div class="line muted small"><span>Tax</span><span>Calculated at checkout</span></div>
          <div class="line total"><span>Subtotal</span><span>${money(cart.subtotal + shipping)}</span></div>
          ${shipping ? `<p class="muted small">Add ${money(100 - cart.subtotal)} more for free shipping.</p>` : ''}
          <button class="btn btn-accent btn-block" id="checkout" ${cart.hasStockProblems ? 'disabled' : ''}>Checkout</button>
          ${Session.loggedIn ? '' : '<p class="muted small" style="margin-bottom:0">You will be asked to sign in or create an account. Your cart is kept.</p>'}
        </aside>
      </div>`;
  }

  /** Inline editor: one dropdown per option group (colour, storage ...). */
  function openEditor(lineEl, line) {
    const box = lineEl.querySelector('.line-edit');
    box.innerHTML = Options.groups(line.item).map((g) => `
      <label>${esc(g.name)}
        <select data-opt="${esc(g.name)}">${g.values.map((v) => `<option value="${esc(v.label)}" ${line.options?.[g.name] === v.label ? 'selected' : ''}>${esc(v.label)}${v.priceDelta ? ` (+${money(v.priceDelta)})` : ''}</option>`).join('')}</select>
      </label>`).join('') + `
      <div class="row" style="gap:8px;margin-top:4px"><button class="btn btn-sm btn-accent" type="button" data-save-edit>Save</button><button class="btn btn-sm btn-ghost" type="button" data-cancel-edit>Cancel</button></div>`;
    box.hidden = false;
    box.querySelector('select')?.focus();
  }

  async function update(key, fn) {
    const line = cart.items.find((l) => l.key === key);
    try {
      cart = await fn(line);
      render();
    } catch (err) {
      toast(err.message, 'err');
      render();
    }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    try {
      cart = await Cart.get();
      render();
    } catch (err) {
      qs('#cart').innerHTML = `<div class="empty"><h2>Could not load your cart</h2><p>${esc(err.message)}</p></div>`;
      return;
    }
    const root = qs('#cart');
    root.addEventListener('click', (e) => {
      const lineEl = e.target.closest('[data-key]');
      if (e.target.closest('#checkout')) { location.href = 'checkout.html'; return; }
      if (!lineEl) return;
      const key = lineEl.dataset.key;
      if (e.target.closest('[data-remove]')) {
        update(key, (l) => Cart.remove(l)).then(() => toast('Item removed'));
        return;
      }
      if (e.target.closest('[data-edit]')) { openEditor(lineEl, cart.items.find((l) => l.key === key)); return; }
      if (e.target.closest('[data-cancel-edit]')) { lineEl.querySelector('.line-edit').hidden = true; return; }
      if (e.target.closest('[data-save-edit]')) {
        const chosen = {};
        lineEl.querySelectorAll('[data-opt]').forEach((sel) => { chosen[sel.dataset.opt] = sel.value; });
        update(key, (l) => Cart.changeOptions(l, chosen)).then(() => toast('Cart updated'));
        return;
      }
      const step = e.target.closest('[data-step]');
      if (step) update(key, (l) => Cart.setQuantity(l, Math.max(0, l.quantity + Number(step.dataset.step))));
    });
    root.addEventListener('change', (e) => {
      if (!e.target.matches('[data-qty]')) return;
      const key = e.target.closest('[data-key]').dataset.key;
      const n = Math.floor(Number(e.target.value));
      if (!Number.isInteger(n) || n < 0) { toast('Quantity must be a whole number', 'err'); render(); return; }
      update(key, (l) => Cart.setQuantity(l, n));
    });
  });
}());
