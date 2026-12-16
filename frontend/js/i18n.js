/**
 * English / French (Canada) language support.
 *
 * The pages are written in English. When French is chosen, this script translates every text node,
 * placeholder, title and aria-label on the page - including content that the other scripts render
 * later (watched with a MutationObserver) - using the dictionary in i18n-fr.js.
 *
 * Dictionary entries are exact phrases ("Add to cart") or templates with numbered slots
 * ("Placed {0}" -> "Passee le {0}"). A slot's captured text is translated too if it is a known phrase.
 * Money and dates are formatted with the fr-CA / en-CA locale (see UI.money / UI.date).
 * Server text (chat replies, emails) is produced in French by the API itself (Accept-Language header).
 */
(function () {
  const KEY = 'sy_lang';
  const read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  const browserFr = (navigator.language || '').toLowerCase().startsWith('fr');
  const lang = read() === 'fr' || read() === 'en' ? read() : (browserFr ? 'fr' : 'en');
  const locale = lang === 'fr' ? 'fr-CA' : 'en-CA';
  document.documentElement.lang = locale;

  const norm = (s) => s.replace(/\s+/g, ' ').trim();
  const DICT = window.I18N_FR || {};
  const exact = new Map();
  const patterns = [];
  for (const [en, fr] of Object.entries(DICT)) {
    const k = norm(en);
    if (/\{\d\}/.test(k)) {
      const order = [];
      const src = k.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\\?\{(\d)\\?\}/g, (_m, n) => { order.push(Number(n)); return '(.+?)'; });
      patterns.push({ re: new RegExp(`^${src}$`), order, fr, len: k.length });
    } else {
      exact.set(k, fr);
    }
  }
  patterns.sort((a, b) => b.len - a.len); // most specific first

  /** A slot's text: a known phrase, or a list of known phrases ("Audio, Phones"). */
  function slot(v) {
    const k = norm(v);
    const known = exact.get(k);
    if (known !== undefined) return known;
    for (const sep of [', ', ' · ']) {
      if (k.includes(sep)) return k.split(sep).map((x) => (exact.has(x) ? exact.get(x) : x)).join(sep);
    }
    return tr(v); // e.g. "postal code is required" inside "Shipping address: {0}"
  }

  /** Translate one string (returns it unchanged when unknown or when the language is English). */
  function tr(text) {
    if (lang !== 'fr' || !text) return text;
    const core = norm(text);
    if (!core || !/[A-Za-z]/.test(core)) return text;
    let out = exact.get(core);
    if (out === undefined) {
      for (const p of patterns) {
        const m = core.match(p.re);
        if (m) {
          out = p.fr.replace(/\{(\d)\}/g, (_x, n) => {
            const v = m[p.order.indexOf(Number(n)) + 1] ?? '';
            return slot(v);
          });
          break;
        }
      }
    }
    if (out === undefined && core.includes(' · ')) {
      // "Samsung · Phones": translate each part that is a known phrase.
      const parts = core.split(' · ');
      const mapped = parts.map((x) => (exact.has(x) ? exact.get(x) : x));
      if (mapped.some((x, i) => x !== parts[i])) out = mapped.join(' · ');
    }
    if (out === undefined) return text;
    const lead = text.match(/^\s*/)[0];
    const trail = text.match(/\s*$/)[0];
    return lead + out + trail;
  }

  /** t('Hello {0}', name) for scripts that build strings (toasts, titles ...). */
  function t(text, ...vars) {
    const s = tr(text);
    return vars.length ? s.replace(/\{(\d)\}/g, (_m, n) => vars[n] ?? '') : s;
  }

  const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE', 'NOSCRIPT']);
  const ATTRS = ['placeholder', 'title', 'aria-label', 'alt', 'data-tip'];
  const done = new WeakMap(); // node -> the value we wrote, so our own writes don't loop

  function skipped(el) {
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      if (SKIP.has(e.tagName) || e.hasAttribute?.('data-no-i18n')) return true;
    }
    return false;
  }

  function doText(node) {
    const v = node.nodeValue;
    if (!v || done.get(node) === v || skipped(node.parentElement)) return;
    const out = tr(v);
    done.set(node, out);
    if (out !== v) node.nodeValue = out;
  }

  function doAttrs(el) {
    // Attributes of form fields (a textarea's placeholder) are translated; only data-no-i18n opts out.
    if (el.closest?.('[data-no-i18n]')) return;
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (!v) continue;
      const out = tr(v);
      if (out !== v) el.setAttribute(a, out);
    }
    if (el.tagName === 'INPUT' && /^(submit|button|reset)$/i.test(el.type) && el.value) {
      const out = tr(el.value);
      if (out !== el.value) el.value = out;
    }
  }

  function walk(root) {
    if (root.nodeType === 3) { doText(root); return; }
    if (root.nodeType !== 1 || SKIP.has(root.tagName)) return;
    doAttrs(root);
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let n = tw.nextNode();
    while (n) {
      if (n.nodeType === 3) doText(n); else doAttrs(n);
      n = tw.nextNode();
    }
  }

  function start() {
    if (lang !== 'fr') return;
    walk(document.body);
    const title = tr(document.title);
    if (title !== document.title) document.title = title;
    new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'childList') m.addedNodes.forEach(walk);
        else if (m.type === 'characterData') doText(m.target);
        else if (m.type === 'attributes') doAttrs(m.target);
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: [...ATTRS, 'value'] });
    new MutationObserver(() => {
      const tt = tr(document.title);
      if (tt !== document.title) document.title = tt;
    }).observe(document.querySelector('title') || document.head, { childList: true, characterData: true, subtree: true });
  }

  function set(next) {
    try { localStorage.setItem(KEY, next); } catch { /* private mode: just reload */ }
    const after = () => location.reload();
    // Remember it on the account too, so emails come in the same language.
    const token = (() => { try { return localStorage.getItem('sy_token'); } catch { return null; } })();
    if (token && window.Api?.api) {
      window.Api.api.put('/users/me', { language: next }).catch(() => {}).finally(after);
    } else {
      after();
    }
  }

  window.I18N = { lang, locale, t, tr, set, walk };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
}());
