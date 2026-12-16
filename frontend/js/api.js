/**
 * Thin client for the REST API plus session and cart helpers.
 * Every page talks to the backend only through this file.
 */
(function () {
  const BASE = window.APP_CONFIG.API_BASE;
  const TOKEN_KEY = 'sy_token';
  const USER_KEY = 'sy_user';
  const GUEST_CART_KEY = 'sy_guest_cart';

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
  };

  class ApiError extends Error {
    constructor(status, message, details) { super(message); this.status = status; this.details = details; }
  }

  async function request(method, path, body, { auth = true, form = false } = {}) {
    const headers = {};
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
    },
    clear() { store.del(TOKEN_KEY); store.del(USER_KEY); },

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

  /** One cart interface for both guests and logged-in users; always returns the API cart shape. */
  const Cart = {
    async get() {
      if (Session.loggedIn) return (await api.get('/cart')).cart;
      const lines = GuestCart.lines();
      const out = [];
      for (const l of lines) {
        try {
          const { item } = await api.get(`/items/${l.itemId}`, { auth: false });
          out.push({ item, quantity: l.quantity, lineTotal: round2(item.price * l.quantity), exceedsStock: l.quantity > item.quantity });
        } catch { /* product gone */ }
      }
      GuestCart.save(out.map((l) => ({ itemId: l.item._id, quantity: l.quantity })));
      return {
        items: out,
        itemCount: out.reduce((n, l) => n + l.quantity, 0),
        subtotal: round2(out.reduce((s, l) => s + l.lineTotal, 0)),
        hasStockProblems: out.some((l) => l.exceedsStock),
      };
    },

    async add(item, quantity = 1) {
      if (Session.loggedIn) {
        const { cart } = await api.post('/cart/items', { itemId: item._id, quantity });
        Cart.setCount(cart.itemCount);
        return cart;
      }
      const lines = GuestCart.lines();
      const line = lines.find((l) => l.itemId === item._id);
      const next = (line ? line.quantity : 0) + quantity;
      if (next > item.quantity) {
        throw new ApiError(400, item.quantity <= 0 ? `${item.name} is out of stock` : `Only ${item.quantity} left in stock for ${item.name}`);
      }
      if (line) line.quantity = next; else lines.push({ itemId: item._id, quantity });
      GuestCart.save(lines);
      Cart.setCount(lines.reduce((n, l) => n + l.quantity, 0));
      return null;
    },

    async setQuantity(item, quantity) {
      if (Session.loggedIn) return (await api.put(`/cart/items/${item._id}`, { quantity })).cart;
      if (quantity > item.quantity) throw new ApiError(400, `Only ${item.quantity} left in stock for ${item.name}`);
      const lines = GuestCart.lines().map((l) => (l.itemId === item._id ? { ...l, quantity } : l)).filter((l) => l.quantity > 0);
      GuestCart.save(lines);
      return Cart.get();
    },

    async remove(item) {
      if (Session.loggedIn) return (await api.del(`/cart/items/${item._id}`)).cart;
      GuestCart.save(GuestCart.lines().filter((l) => l.itemId !== item._id));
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

  window.Api = { api, ApiError, Session, Cart, GuestCart };
}());
