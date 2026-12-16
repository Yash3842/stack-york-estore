/**
 * Thin client for the REST API plus session and cart helpers.
 * Every page talks to the backend only through this file.
 */
(function () {
  const BASE = window.APP_CONFIG.API_BASE;
  const TOKEN_KEY = 'sy_token';
  const USER_KEY = 'sy_user';
  const GUEST_CART_KEY = 'sy_guest_cart';
  const ACCOUNTS_KEY = 'sy_accounts'; // other signed-in accounts on this browser, for "Switch account"


  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
  };

  class ApiError extends Error {
    constructor(status, message, details) { super(message); this.status = status; this.details = details; }
  }

  async function request(method, path, body, { auth = true, form = false } = {}) {
    const headers = { 'Accept-Language': window.I18N?.lang === 'fr' ? 'fr-CA' : 'en-CA' };
    const token = store.get(TOKEN_KEY);
    if (auth && token) headers.Authorization = `Bearer ${token}`;
    let payload;
    if (form) payload = body;
    else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }

    let res;
    try {
      res = await fetch(BASE + path, { method, headers, body: payload });
    } catch {
      throw new ApiError(0, 'Cannot reach the store server. Check your connection and try again.');
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && token) { // expired token: sign out and let the page update its header
      Session.clear();
      window.dispatchEvent(new Event('session-expired'));
    }
    if (!res.ok) throw new ApiError(res.status, data.message || `Request failed (${res.status})`, data.details);
    return data;
  }

  const api = {
    get: (p, o) => request('GET', p, undefined, o),
    post: (p, b, o) => request('POST', p, b, o),
    put: (p, b, o) => request('PUT', p, b, o),
    patch: (p, b, o) => request('PATCH', p, b, o),
    del: (p, o) => request('DELETE', p, undefined, o),
    upload: (p, formData) => request('POST', p, formData, { form: true }),
  };

  const Session = {
    get token() { return store.get(TOKEN_KEY); },
    get user() { try { return JSON.parse(store.get(USER_KEY) || 'null'); } catch { return null; } },
    get loggedIn() { return !!store.get(TOKEN_KEY); },
    get isAdmin() { return this.user?.role === 'admin'; },
    save({ token, user }) {
      if (token) store.set(TOKEN_KEY, token);
      if (user) store.set(USER_KEY, JSON.stringify(user));
      const t = token || store.get(TOKEN_KEY);
      const u = user || Session.user;
      if (t && u) Session.remember({ token: t, user: u });
    },
    /** Signs out of the current account only (other saved accounts stay). */
    clear() {
      const current = Session.user;
      if (current) Session.forget(current._id);
      store.del(TOKEN_KEY);
      store.del(USER_KEY);
    },

    /** Accounts signed in on this browser: [{ token, user }], current one included. */
    get accounts() { try { return JSON.parse(store.get(ACCOUNTS_KEY) || '[]'); } catch { return []; } },
    remember(entry) {
      const list = Session.accounts.filter((a) => a.user._id !== entry.user._id);
      list.unshift({ token: entry.token, user: { _id: entry.user._id, firstName: entry.user.firstName, lastName: entry.user.lastName, email: entry.user.email, role: entry.user.role } });
      store.set(ACCOUNTS_KEY, JSON.stringify(list.slice(0, 5)));
    },
    forget(id) { store.set(ACCOUNTS_KEY, JSON.stringify(Session.accounts.filter((a) => a.user._id !== id))); },
    /** Makes another saved account the current one. */
    async switchTo(id) {
      const entry = Session.accounts.find((a) => a.user._id === id);
      if (!entry) throw new ApiError(404, 'That account is no longer signed in');
      const prev = { token: store.get(TOKEN_KEY), user: Session.user };
      store.set(TOKEN_KEY, entry.token);
      store.set(USER_KEY, JSON.stringify(entry.user));
      try {
        const { user } = await api.get('/users/me');
        Session.save({ token: entry.token, user });
      } catch (err) {
        Session.forget(id);
        if (prev.token && prev.user) Session.save(prev); // stay on the account we were using
        throw new ApiError(401, `The sign-in for ${entry.user.email} has expired - please sign in again`);
      }
    },

    /** Logs in or registers, then moves any guest cart onto the account. */
    async start(result) {
      Session.save(result);
      const guest = GuestCart.lines();
      if (guest.length) {
        try { await api.post('/cart/merge', { items: guest }); GuestCart.clear(); } catch { /* keep guest cart */ }
      }
      await Cart.refreshCount();
    },
    async logout() {
      try { await api.post('/auth/logout'); } catch { /* token may be expired */ }
      Session.clear();
    },
  };

  /** Cart for visitors who are not logged in - kept in the browser. */
  const GuestCart = {
    lines() { try { return JSON.parse(store.get(GUEST_CART_KEY) || '[]'); } catch { return []; } },
    save(lines) { store.set(GUEST_CART_KEY, JSON.stringify(lines)); },
    clear() { store.del(GUEST_CART_KEY); },
  };

  const round2 = (n) => Math.round(n * 100) / 100;

  /**
   * Product options (see backend utils/options.js): checks a choice such as
   * { Colour: 'Black', Storage: '256 GB' } against the item, filling in defaults.
   */
  const Options = {
    groups: (item) => (item.options || []).filter((g) => g.values && g.values.length),
    resolve(item, chosen = {}) {
      const options = {};
      let delta = 0;
      let imageUrl = item.imageUrl;
      for (const g of Options.groups(item)) {
        const value = g.values.find((v) => v.label === chosen[g.name]) || g.values[0];
        options[g.name] = value.label;
        delta += Number(value.priceDelta) || 0;
        if (value.imageUrl) imageUrl = value.imageUrl;
      }
      return { options, unitPrice: round2(item.price + delta), imageUrl };
    },
    key: (itemId, options = {}) => [itemId, ...Object.entries(options).map(([k, v]) => `${k}=${v}`)].join('|'),
    text: (options = {}) => Object.values(options).join(' · '),
    /** True when the customer has a real choice to make (some group has 2+ values). */
    hasChoices: (item) => Options.groups(item).some((g) => g.values.length > 1),
  };

  /** One cart interface for both guests and logged-in users; always returns the API cart shape. */
  const Cart = {
    async get() {
      if (Session.loggedIn) return (await api.get('/cart')).cart;
      const lines = GuestCart.lines();
      const products = {};
      for (const id of [...new Set(lines.map((l) => l.itemId))]) {
        try { products[id] = (await api.get(`/items/${id}`, { auth: false })).item; } catch { /* product gone */ }
      }
      const wanted = {};
      for (const l of lines) wanted[l.itemId] = (wanted[l.itemId] || 0) + l.quantity;
      const out = [];
      for (const l of lines) {
        const item = products[l.itemId];
        if (!item) continue;
        const choice = Options.resolve(item, l.options);
        out.push({
          key: Options.key(item._id, choice.options), item, options: choice.options, optionText: Options.text(choice.options),
          imageUrl: choice.imageUrl, unitPrice: choice.unitPrice, quantity: l.quantity,
          lineTotal: round2(choice.unitPrice * l.quantity), exceedsStock: wanted[item._id] > item.quantity,
        });
      }
      GuestCart.save(out.map((l) => ({ itemId: l.item._id, quantity: l.quantity, options: l.options })));
      return {
        items: out,
        itemCount: out.reduce((n, l) => n + l.quantity, 0),
        subtotal: round2(out.reduce((s, l) => s + l.lineTotal, 0)),
        hasStockProblems: out.some((l) => l.exceedsStock),
      };
    },

    /** options: e.g. { Colour: 'Black', Storage: '256 GB' }; missing groups use the first value. */
    async add(item, quantity = 1, chosen = {}) {
      const { options } = Options.resolve(item, chosen);
      if (Session.loggedIn) {
        const { cart } = await api.post('/cart/items', { itemId: item._id, quantity, options });
        Cart.setCount(cart.itemCount);
        return cart;
      }
      const lines = GuestCart.lines();
      const key = Options.key(item._id, options);
      const line = lines.find((l) => Options.key(l.itemId, l.options || {}) === key);
      const total = lines.filter((l) => l.itemId === item._id).reduce((n, l) => n + l.quantity, 0) + quantity;
      if (total > item.quantity) {
        throw new ApiError(400, item.quantity <= 0 ? `${item.name} is out of stock` : `Only ${item.quantity} left in stock for ${item.name}`);
      }
      if (line) line.quantity += quantity; else lines.push({ itemId: item._id, quantity, options });
      GuestCart.save(lines);
      Cart.setCount(lines.reduce((n, l) => n + l.quantity, 0));
      return null;
    },

    /** line: a line from Cart.get() (has key, item, options). */
    async setQuantity(line, quantity) {
      if (Session.loggedIn) return (await api.put(`/cart/items/${encodeURIComponent(line.key)}`, { quantity })).cart;
      const lines = GuestCart.lines();
      const others = lines.filter((l) => l.itemId === line.item._id && Options.key(l.itemId, l.options || {}) !== line.key)
        .reduce((n, l) => n + l.quantity, 0);
      if (others + quantity > line.item.quantity) throw new ApiError(400, `Only ${line.item.quantity} left in stock for ${line.item.name}`);
      GuestCart.save(lines.map((l) => (Options.key(l.itemId, l.options || {}) === line.key ? { ...l, quantity } : l)).filter((l) => l.quantity > 0));
      return Cart.get();
    },

    /** Changes the colour/storage/... of a cart line (same quantity). */
    async changeOptions(line, chosen) {
      const { options } = Options.resolve(line.item, chosen);
      if (Session.loggedIn) return (await api.put(`/cart/items/${encodeURIComponent(line.key)}`, { quantity: line.quantity, options })).cart;
      const target = Options.key(line.item._id, options);
      let lines = GuestCart.lines();
      const existing = lines.find((l) => Options.key(l.itemId, l.options || {}) === target);
      if (existing && target !== line.key) {
        existing.quantity = Math.min(existing.quantity + line.quantity, 99);
        lines = lines.filter((l) => Options.key(l.itemId, l.options || {}) !== line.key);
      } else {
        lines = lines.map((l) => (Options.key(l.itemId, l.options || {}) === line.key ? { ...l, options } : l));
      }
      GuestCart.save(lines);
      return Cart.get();
    },

    async remove(line) {
      if (Session.loggedIn) return (await api.del(`/cart/items/${encodeURIComponent(line.key)}`)).cart;
      GuestCart.save(GuestCart.lines().filter((l) => Options.key(l.itemId, l.options || {}) !== line.key));
      return Cart.get();
    },

    setCount(n) {
      document.querySelectorAll('[data-cart-count]').forEach((el) => {
        el.textContent = n;
        el.hidden = !n;
      });
    },

    async refreshCount() {
      try {
        if (Session.loggedIn) Cart.setCount((await api.get('/cart')).cart.itemCount);
        else Cart.setCount(GuestCart.lines().reduce((n, l) => n + l.quantity, 0));
      } catch { /* not critical */ }
    },
  };

  window.Api = { api, ApiError, Session, Cart, GuestCart, Options };
}());
