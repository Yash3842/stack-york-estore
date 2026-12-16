/**
 * Floating store-helper chat (talks to POST /api/chat).
 * - Every message gets a reply (products, FAQ answers, order status, or a helpful fallback).
 * - "End chat" (button, or typing end / stop / bye / thanks) closes the conversation;
 *   "Start a new chat" begins a fresh one.
 * - The conversation is kept while you move between pages (sessionStorage).
 */
(function () {
  const { api } = window.Api;
  const { esc, money } = window.UI;
  const KEY = 'sy_chat';
  const GREETING = 'Hi! I can find products ("headphones under 400"), track your orders, help with returns and cancellations, and answer questions about shipping and payment.';
  const START_CHIPS = ['Laptops under $1000', 'Track my order', 'Returns', 'Cancel an order', 'Shipping'];

  const load = () => { try { return JSON.parse(sessionStorage.getItem(KEY)) || null; } catch { return null; } };
  const save = (s) => { try { sessionStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ } };

  document.addEventListener('DOMContentLoaded', () => {
    let state = load() || { messages: [{ who: 'bot', html: esc(GREETING), chips: START_CHIPS }], ended: false, open: false };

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
      <header>
        <span>Store helper</span>
        <span style="display:flex;gap:4px;align-items:center">
          <button class="linklike chat-end" type="button">End chat</button>
          <button class="close linklike" type="button" aria-label="Minimise chat" style="text-decoration:none;color:var(--ink);font-size:20px;line-height:1">&times;</button>
        </span>
      </header>
      <div class="chat-log" aria-live="polite"></div>
      <form><input name="m" placeholder="Type a question..." aria-label="Message" maxlength="300" autocomplete="off"><button class="btn btn-sm" type="submit">Send</button></form>
      <div class="chat-ended" hidden><span class="muted small">This chat has ended.</span><button class="btn btn-sm btn-accent chat-restart" type="button">Start a new chat</button></div>`;
    document.body.append(box, fab);
    const log = box.querySelector('.chat-log');
    const form = box.querySelector('form');
    const input = form.m;

    function render() {
      log.innerHTML = state.messages.map((m, i) => `
        <div class="chat-msg ${m.who}">${m.html}</div>
        ${m.chips && i === state.messages.length - 1 && !state.ended ? `<div class="chat-chips">${m.chips.map((c) => `<button type="button" class="chip" data-chip="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}`).join('');
      form.hidden = state.ended;
      box.querySelector('.chat-ended').hidden = !state.ended;
      box.querySelector('.chat-end').hidden = state.ended;
      log.scrollTop = log.scrollHeight;
      save(state);
    }

    const push = (who, html, chips) => { state.messages.push({ who, html, chips }); render(); };

    function toggle(open) {
      box.hidden = !open;
      state.open = open;
      fab.setAttribute('aria-expanded', String(open));
      save(state);
      if (open) { render(); if (!state.ended) input.focus(); }
    }

    function endChat(text) {
      if (text) push('bot', esc(text));
      state.ended = true;
      render();
    }

    async function send(text) {
      if (!text || state.ended) return;
      push('me', esc(text));
      const typing = document.createElement('div');
      typing.className = 'chat-msg bot typing';
      typing.innerHTML = '<span></span><span></span><span></span>';
      log.querySelector('.chat-chips')?.remove();
      log.appendChild(typing);
      log.scrollTop = log.scrollHeight;
      try {
        const res = await api.post('/chat', { message: text });
        typing.remove();
        const list = res.products?.length ? `<br>${res.products.map((p) => `&bull; <a href="product.html?id=${p._id}">${esc(p.name)}</a> - ${money(p.price)}`).join('<br>')}` : '';
        if (res.end) { endChat(res.reply); return; }
        const safe = (h) => /^[a-z]+\.html([?#][\w=&%#.-]*)?$/i.test(h);
        const actions = res.actions?.length ? `<div class="chat-actions">${res.actions.filter((a) => safe(a.href)).map((a) => `<a class="btn btn-sm btn-accent" href="${esc(a.href)}">${esc(a.label)}</a>`).join('')}</div>` : '';
        push('bot', esc(res.reply) + list + actions, res.suggestions);
      } catch (err) {
        typing.remove();
        push('bot', `${esc(err.message)} Please try again in a moment.`, START_CHIPS);
      }
    }

    fab.addEventListener('click', () => toggle(box.hidden));
    box.querySelector('.close').addEventListener('click', () => toggle(false));
    box.querySelector('.chat-end').addEventListener('click', () => endChat('Thanks for chatting! This conversation is closed - tap "Start a new chat" any time you need help.'));
    box.querySelector('.chat-restart').addEventListener('click', () => {
      state = { messages: [{ who: 'bot', html: esc(GREETING), chips: START_CHIPS }], ended: false, open: true };
      render();
      input.focus();
    });
    log.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-chip]');
      if (!chip) return;
      if (chip.dataset.chip === 'End chat') { endChat('Thanks for chatting! This conversation is closed - tap "Start a new chat" any time you need help.'); return; }
      send(chip.dataset.chip);
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = input.value.trim();
      input.value = '';
      send(text);
    });

    if (state.open) toggle(true);
  });
}());
