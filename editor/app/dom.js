// Tiny helpers for building the editor's screens without a framework.

export const h = (tag, props = {}, ...children) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
};

export const clear = (el) => { while (el.firstChild) el.firstChild.remove(); return el; };

// A short message at the bottom of the screen.
export const toast = (message, { kind = 'info', ms = 5000, action } = {}) => {
  let box = document.querySelector('.toasts');
  if (!box) { box = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.append(box); }
  let act = null;
  if (action && action.href) act = h('a', { href: action.href, target: '_blank', rel: 'noopener' }, action.label);
  else if (action) act = h('button', { type: 'button', class: 'toast-btn', onclick: () => { t.remove(); action.onClick(); } }, action.label);
  const t = h('div', { class: `toast toast--${kind}` }, h('span', {}, message), act);
  box.append(t);
  setTimeout(() => t.remove(), ms);
  return t;
};

// A dialog that answers with the value of the button pressed (or null when closed).
// body can be a function that gets close(value), for buttons inside the body.
export const dialog = ({ title, body, buttons = [{ label: 'OK', value: true, primary: true }], wide = false }) =>
  new Promise((resolve) => {
    const d = h('dialog', { class: `dlg${wide ? ' dlg--wide' : ''}` });
    const close = (v) => { d.close(); d.remove(); resolve(v); };
    d.append(
      h('h2', { class: 'dlg-title' }, title),
      h('div', { class: 'dlg-body' }, typeof body === 'function' ? body(close) : body),
      h('div', { class: 'dlg-buttons' }, buttons.map((b) => h('button', { type: 'button', class: `btn${b.primary ? ' btn--primary' : ''}${b.danger ? ' btn--danger' : ''}`, onclick: () => close(b.value) }, b.label))),
    );
    d.addEventListener('cancel', (e) => { e.preventDefault(); close(null); });
    document.body.append(d);
    d.showModal();
    const first = d.querySelector('.btn--primary') || d.querySelector('button');
    if (first) first.focus();
  });

export const timeAgo = (ms) => {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
};

export const dateTime = (d) => new Date(d).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
