// Starts the editor: sign-in screen for visitors who are not signed in, the editor for everyone else.

import { h, clear } from './dom.js';
import { api } from './api.js';
import { loadSiteCss } from './render-frame.js';
import { startEditor } from './editor.js';

const root = document.getElementById('app');

const fail = (message) => clear(root).append(h('div', { class: 'signin' }, h('div', { class: 'card' },
  h('h1', { class: 'card-h' }, 'Kardia Church'), h('p', { class: 'card-sub' }, 'Website editor'),
  h('p', { class: 'fld-err' }, message),
  h('button', { type: 'button', class: 'btn btn--primary', onclick: () => location.reload() }, 'Try again'))));

const loadGoogle = () => new Promise((resolve, reject) => {
  if (window.google && window.google.accounts) return resolve();
  const s = document.createElement('script');
  s.src = 'https://accounts.google.com/gsi/client';
  s.async = true;
  s.onload = () => resolve();
  s.onerror = () => reject(new Error('Google sign-in could not load. Check the internet connection, then reload the page.'));
  document.head.append(s);
});

const signIn = (config, message = '') => {
  const msg = h('p', { class: 'card-msg', role: 'status' }, message);
  const err = h('p', { class: 'fld-err', role: 'alert' });
  const gbtn = h('div', { class: 'gbtn' });
  const finish = async (path, body) => {
    err.textContent = '';
    try {
      await api('POST', path, body);
      location.reload();
    } catch (e) { err.textContent = e.message; }
  };

  let dev = null;
  if (config.devSignIn) {
    const email = h('input', { class: 'inp', type: 'email', name: 'email', placeholder: 'tester@example.org', required: true });
    const name = h('input', { class: 'inp', type: 'text', name: 'name', placeholder: 'Test Person' });
    dev = h('form', { class: 'dev' },
      h('p', { class: 'hint' }, 'Test sign-in (only on this computer, for trying the editor out)'),
      email, name, h('button', { type: 'submit', class: 'btn' }, 'Sign in for testing'));
    dev.addEventListener('submit', (e) => { e.preventDefault(); finish('/api/dev-sign-in', { email: email.value, name: name.value }); });
  }

  clear(root).append(h('div', { class: 'signin' }, h('div', { class: 'card' },
    h('h1', { class: 'card-h' }, 'Kardia Church'),
    h('p', { class: 'card-sub' }, 'Website editor'),
    msg,
    config.googleClientId ? gbtn : h('p', { class: 'note' }, 'Google sign-in is not set up yet.'),
    err,
    h('p', { class: 'hint' }, 'Only people a site admin has invited can sign in. Sign in with the email address the invitation was sent to.'),
    dev)));

  if (config.googleClientId) {
    loadGoogle().then(() => {
      window.google.accounts.id.initialize({
        client_id: config.googleClientId,
        callback: (r) => finish('/api/sign-in', { credential: r.credential }),
        auto_select: false,
        cancel_on_tap_outside: true,
        ux_mode: 'popup',
      });
      window.google.accounts.id.renderButton(gbtn, { theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill', width: 280 });
    }).catch((e) => { err.textContent = e.message; });
  }
};

const boot = async () => {
  let config;
  let me;
  try {
    config = await api('GET', '/api/config');
    ({ user: me } = await api('GET', '/api/me'));
  } catch (e) { return fail(e.message); }
  if (!me) return signIn(config);
  let site;
  try {
    [{ site }] = await Promise.all([api('GET', '/api/site'), loadSiteCss()]);
  } catch (e) {
    if (e.status === 401) return signIn(config);
    return fail(e.message);
  }
  startEditor(root, {
    me,
    config,
    site,
    onSignedOut: (message) => {
      if (window.google && window.google.accounts) window.google.accounts.id.disableAutoSelect();
      signIn(config, message);
    },
  });
};

boot();
