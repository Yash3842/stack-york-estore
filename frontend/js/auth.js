/** Login and registration views. */
(function () {
  const { api, Session } = window.Api;
  const { qs, esc, param, formData, showError, busy, addressForm, cardForm, toast } = window.UI;

  // Only allow redirects back to our own pages.
  const next = () => {
    const n = param('next') || '';
    return /^[a-z-]+\.html(\?[\w=&%.-]*)?$/i.test(n) ? n : 'index.html';
  };

  function done() {
    const n = next();
    location.href = n === 'index.html' && Session.isAdmin ? 'admin.html' : n;
  }

  function initLogin(form) {
    document.querySelectorAll('[data-demo]').forEach((b) => b.addEventListener('click', () => {
      const [email, password] = b.dataset.demo.split('|');
      form.email.value = email;
      form.password.value = password;
      form.requestSubmit();
    }));
    if (param('next')) qs('#reg-link').href = `register.html?next=${encodeURIComponent(next())}`;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = formData(form);
      if (!data.email || !data.password) return showError(qs('#err'), new Error('Enter your email and password'));
      const btn = e.submitter;
      busy(btn, true, 'Signing in...');
      try {
        await Session.start(await api.post('/auth/login', data, { auth: false }));
        toast('Welcome back!');
        done();
      } catch (err) {
        busy(btn, false);
        showError(qs('#err'), err);
      }
      return undefined;
    });
  }

  function initRegister(form) {
    if (param('next')) qs('#login-link').href = `login.html?next=${encodeURIComponent(next())}`;
    qs('#ship').innerHTML = addressForm('shippingAddress');
    qs('#card').innerHTML = cardForm('card');
    // Use the mobile number as the address phone unless the person types a different one.
    form.phone.addEventListener('input', () => {
      const p = form.querySelector('[name="shippingAddress.phone"]');
      if (!p.dataset.touched) p.value = form.phone.value;
    });
    form.querySelector('[name="shippingAddress.phone"]').addEventListener('input', (e) => { e.target.dataset.touched = '1'; });
    qs('#addCard').addEventListener('change', (e) => { qs('#card').disabled = !e.target.checked; qs('#card').hidden = !e.target.checked; });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = formData(form);
      if (data.password !== data.confirm) return showError(qs('#err'), new Error('Passwords do not match'));
      delete data.confirm;
      if (data.card) data.card = { ...data.card, expiryMonth: Number(data.card.expiryMonth), expiryYear: Number(data.card.expiryYear) };
      const btn = e.submitter;
      busy(btn, true, 'Creating account...');
      try {
        const result = await api.post('/auth/register', { ...data, language: window.I18N?.lang || 'en' }, { auth: false });
        await Session.start(result);
        if (result.verification?.demoCode) {
          try { sessionStorage.setItem('sy_demo_code', result.verification.demoCode); } catch { /* ignore */ }
        }
        toast(`Account created - we emailed a 6-digit code to ${data.email} to verify it`);
        setTimeout(done, 900);
      } catch (err) {
        busy(btn, false);
        showError(qs('#err'), err);
      }
      return undefined;
    });
  }

  /** Quick "Continue as" buttons for accounts already signed in on this browser, and the "add account" note. */
  function savedAccounts(form, adding) {
    const current = Session.user;
    const others = Session.accounts.filter((a) => !current || a.user._id !== current._id);
    const box = document.createElement('div');
    box.className = 'saved-accounts';
    box.innerHTML = `${adding && current ? `<div class="alert alert-ok">Adding another account - you'll stay signed in as ${esc(current.firstName)} too and can switch from the menu at the top.</div>` : ''}
      ${others.length ? `<p class="suggest-title" style="margin:0 0 6px">Continue as</p>${others.map((a) => `<button type="button" class="acct-switch" data-switch="${esc(a.user._id)}"><span class="avatar">${esc((a.user.firstName || '?')[0])}</span><span><strong>${esc(a.user.firstName)} ${esc(a.user.lastName || '')}</strong><br><span class="muted small">${esc(a.user.email)}</span></span></button>`).join('')}<div class="divider">or use another account</div>` : ''}`;
    form.before(box);
    box.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-switch]');
      if (!b) return;
      try {
        await Session.switchTo(b.dataset.switch);
        toast(`Signed in as ${Session.user.firstName}`);
        done();
      } catch (err) { showError(qs('#err'), err); b.remove(); }
    });
  }

  /** "Continue with Google" - shown only when the server has a Google Client ID. */
  function initGoogle() {
    window.UI.googleButton(qs('#google-wrap'), qs('#google-btn'), {
      text: qs('#register') ? 'signup_with' : 'continue_with',
      onSignedIn: (result) => {
        toast(result.created ? 'Account created with Google - welcome!' : 'Signed in with Google');
        done();
      },
      onError: (err) => showError(qs('#err'), err),
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    const adding = param('add') === '1';
    if (Session.loggedIn && !adding) { done(); return; }
    initGoogle();
    const login = qs('#login');
    if (login) savedAccounts(login, adding);
    const register = qs('#register');
    if (login) initLogin(login);
    if (register) initRegister(register);
  });
}());
