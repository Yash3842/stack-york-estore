/** Floating store-helper chat (talks to POST /api/chat). */
(function () {
  const { api } = window.Api;
  const { esc, money } = window.UI;

  document.addEventListener('DOMContentLoaded', () => {
    const fab = document.createElement('button');
    fab.className = 'btn chat-fab';
    fab.type = 'button';
    fab.textContent = 'Need help?';
    fab.setAttribute('aria-expanded', 'false');
    const box = document.createElement('section');
    box.className = 'chat-box';
    box.hidden = true;
    box.setAttribute('aria-label', 'Store helper chat');
    box.innerHTML = `
      <header><span>Store helper</span><button class="close linklike" type="button" aria-label="Close chat" style="text-decoration:none;color:var(--ink)">&times;</button></header>
      <div class="chat-log" aria-live="polite"><div class="chat-msg bot">Hi! Ask me about products ("headphones under 400"), shipping, returns or payment.</div></div>
      <form><input name="m" placeholder="Type a question..." aria-label="Message" maxlength="300" autocomplete="off"><button class="btn btn-sm" type="submit">Send</button></form>`;
    document.body.append(box, fab);
    const log = box.querySelector('.chat-log');
    const add = (html, who) => {
      const el = document.createElement('div');
      el.className = `chat-msg ${who}`;
      el.innerHTML = html;
      log.appendChild(el);
      log.scrollTop = log.scrollHeight;
    };
    const toggle = (open) => {
      box.hidden = !open;
      fab.setAttribute('aria-expanded', String(open));
      if (open) box.querySelector('input').focus();
    };
    fab.addEventListener('click', () => toggle(box.hidden));
    box.querySelector('.close').addEventListener('click', () => toggle(false));
    box.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = e.target.m;
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      add(esc(text), 'me');
      try {
        const { reply, products } = await api.post('/chat', { message: text }, { auth: false });
        add(esc(reply) + (products.length ? `<br>${products.map((p) => `&bull; <a href="product.html?id=${p._id}">${esc(p.name)}</a> - ${money(p.price)}`).join('<br>')}` : ''), 'bot');
      } catch (err) {
        add(esc(err.message), 'bot');
      }
    });
  });
}());
