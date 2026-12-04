/** Login and registration views. */
(function () {
  const { api, Session } = window.Api;
  const { qs, param, formData, showError, busy, addressForm, cardForm, toast } = window.UI;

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
        const result = await api.post('/auth/register', data, { auth: false });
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

  /** "Continue with Google" - shown only when the server has a Google Client ID. */
  async function initGoogle() {
    let clientId;
    try { clientId = (await api.get('/config', { auth: false })).googleClientId; } catch { return; }
    if (!clientId) return;
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => {
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: async ({ credential }) => {
          try {
            const result = await api.post('/auth/google', { credential }, { auth: false });
            await Session.start(result);
            toast(result.created ? 'Account created with Google - welcome!' : 'Signed in with Google');
            done();
          } catch (err) {
            showError(qs('#err'), err);
          }
        },
      });
      const wrap = qs('#google-wrap');
      wrap.hidden = false;
      window.google.accounts.id.renderButton(qs('#google-btn'), {
        theme: 'outline', size: 'large', shape: 'pill', width: Math.min(qs('#google-btn').clientWidth || 360, 400),
        text: qs('#register') ? 'signup_with' : 'continue_with',
      });
    };
    document.head.appendChild(script);
  }

  document.addEventListener('DOMContentLoaded', () => {
    if (Session.loggedIn) { done(); return; }
    initGoogle();
    const login = qs('#login');
    const register = qs('#register');
    if (login) initLogin(login);
    if (register) initRegister(register);
  });
}());
