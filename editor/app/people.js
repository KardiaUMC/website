// The People screen (admins only): who can edit, inviting someone, changing roles, removing access.

import { h, clear, dialog, toast, dateTime } from './dom.js';
import { api } from './api.js';

const invitation = (name, email) => {
  const hi = name ? `Hi ${name.split(/\s+/)[0]},` : 'Hi,';
  return `${hi}

I've added you as an editor of the Kardia Church website.

1. Open ${location.origin}
2. Press "Sign in with Google" and choose ${email}.

If ${email} isn't a Google account yet, you can make a free one with that same address (no Gmail needed): go to https://accounts.google.com/signup and choose "Use your existing email".

Changes you make are saved as a draft, and nothing goes live until you press Publish.`;
};

export const openPeople = async (E) => {
  const list = h('div', { class: 'people' }, h('p', { class: 'note' }, 'Loading…'));
  const email = h('input', { class: 'inp', type: 'email', placeholder: 'name@example.org', autocomplete: 'off', required: true });
  const name = h('input', { class: 'inp', type: 'text', placeholder: 'Their name', autocomplete: 'off' });
  const role = h('select', { class: 'inp' }, h('option', { value: 'editor' }, 'Editor'), h('option', { value: 'admin' }, 'Admin'));
  const err = h('p', { class: 'fld-err', role: 'alert' });
  const out = h('div', { class: 'invite-out', hidden: true });

  const load = async () => {
    try {
      const { people } = await api('GET', '/api/people');
      clear(list).append(h('table', { class: 'tbl' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Person'), h('th', {}, 'Role'), h('th', {}, 'Status'), h('th', {}, ''))),
        h('tbody', {}, people.map((p) => {
          const me = p.email === E.S.me.email;
          const sel = h('select', { class: 'inp inp--sm', disabled: me, 'aria-label': `Role for ${p.email}` },
            h('option', { value: 'editor', selected: p.role === 'editor' }, 'Editor'),
            h('option', { value: 'admin', selected: p.role === 'admin' }, 'Admin'));
          sel.addEventListener('change', async () => {
            try { await api('PATCH', `/api/people/${encodeURIComponent(p.email)}`, { role: sel.value }); toast(`${p.name || p.email} is now ${sel.value === 'admin' ? 'an admin' : 'an editor'}.`); } catch (e) { toast(e.message, { kind: 'error' }); load(); }
          });
          const remove = me ? h('span', { class: 'hint' }, 'You') : h('button', {
            type: 'button',
            class: 'btn btn--quiet btn--sm',
            onclick: async () => {
              const ok = await dialog({ title: 'Remove this person?', body: h('p', {}, `${p.name || p.email} will no longer be able to open the editor. Their published changes stay on the site.`), buttons: [{ label: 'Cancel', value: false }, { label: 'Remove', value: true, danger: true }] });
              if (!ok) return;
              try { await api('DELETE', `/api/people/${encodeURIComponent(p.email)}`); toast('Removed.'); load(); } catch (e) { toast(e.message, { kind: 'error' }); }
            },
          }, 'Remove');
          const status = p.status === 'invited' ? `Invited ${p.invited_at ? dateTime(p.invited_at) : ''}` : p.last_login ? `Last signed in ${dateTime(p.last_login)}` : 'Active';
          return h('tr', {},
            h('td', {}, h('div', { class: 'who' }, p.name || '', h('span', { class: 'hint' }, p.email))),
            h('td', {}, sel),
            h('td', {}, h('span', { class: `tag tag--${p.status}` }, status)),
            h('td', {}, remove));
        }))));
    } catch (e) {
      clear(list).append(h('p', { class: 'fld-err' }, e.message));
    }
  };

  const showInvitation = (n, em) => {
    const text = h('textarea', { class: 'inp', rows: '11', readonly: true });
    text.value = invitation(n, em);
    const copy = h('button', { type: 'button', class: 'btn btn--primary', onclick: async () => {
      try { await navigator.clipboard.writeText(text.value); copy.textContent = 'Copied'; } catch { text.select(); document.execCommand('copy'); copy.textContent = 'Copied'; }
    } }, 'Copy the invitation');
    clear(out).append(
      h('p', {}, h('strong', {}, `${em} can now sign in. `), 'Send them this message from your own email:'),
      text, h('div', { class: 'row' }, copy));
    out.hidden = false;
  };

  const form = h('form', { class: 'invite', novalidate: true },
    h('h3', { class: 'sub' }, 'Invite someone'),
    h('div', { class: 'invite-row' },
      h('label', { class: 'fld' }, h('span', { class: 'lbl' }, 'Email address'), email),
      h('label', { class: 'fld' }, h('span', { class: 'lbl' }, 'Name'), name),
      h('label', { class: 'fld' }, h('span', { class: 'lbl' }, 'Role'), role),
      h('button', { type: 'submit', class: 'btn btn--primary' }, 'Invite')),
    h('p', { class: 'hint' }, 'Editors can change and publish pages. Admins can also invite and remove people.'),
    err, out);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    const em = email.value.trim().toLowerCase();
    try {
      await api('POST', '/api/people', { email: em, name: name.value.trim(), role: role.value });
      showInvitation(name.value.trim(), em);
      email.value = '';
      name.value = '';
      role.value = 'editor';
      load();
    } catch (x) { err.textContent = x.message; }
  });

  load();
  await dialog({ title: 'People who can edit', body: h('div', {}, form, list), buttons: [{ label: 'Close', value: true, primary: true }], wide: true });
};
