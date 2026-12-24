// Choosing where a link goes: a page on this site, a web address, an email address or a phone number.

import { h } from './dom.js';

const KINDS = [
  ['page', 'A page on this site'],
  ['web', 'A web address'],
  ['email', 'An email address'],
  ['phone', 'A phone number'],
];

const parse = (href, pages) => {
  const v = String(href || '').trim();
  if (!v) return { kind: 'page', value: '' };
  if (/^mailto:/i.test(v)) return { kind: 'email', value: v.slice(7) };
  if (/^tel:/i.test(v)) return { kind: 'phone', value: v.slice(4) };
  const path = v === '/home' ? '/' : v;
  if (pages.some((p) => p.path === path)) return { kind: 'page', value: path };
  return { kind: 'web', value: v };
};

const build = (kind, value) => {
  const v = value.trim();
  if (!v) return { error: kind === 'page' ? 'Choose a page.' : 'Fill this in.' };
  if (kind === 'page') return { href: v };
  if (kind === 'email') return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) ? { href: `mailto:${v}` } : { error: 'That does not look like an email address.' };
  if (kind === 'phone') {
    const digits = v.replace(/[^\d+]/g, '');
    return digits.replace(/\D/g, '').length >= 7 ? { href: `tel:${digits}` } : { error: 'That does not look like a phone number.' };
  }
  if (/^(\/|#)/.test(v)) return { href: v };
  if (/^https?:\/\/[^\s]+\.[^\s]+/i.test(v)) return { href: v };
  if (/^[^\s/]+\.[^\s]+/.test(v)) return { href: `https://${v}` };
  return { error: 'Enter a full web address, like https://example.org.' };
};

// The fields, plus value() which answers { href, newWindow } or { error }.
// onChange is called with a valid value whenever the person changes something.
export const linkFields = ({ href, newWindow, pages, onChange, idPrefix = 'lnk' }) => {
  const start = parse(href, pages);
  const kind = h('select', { id: `${idPrefix}-kind`, class: 'inp' }, KINDS.map(([k, label]) => h('option', { value: k, selected: k === start.kind }, label)));
  const pageSel = h('select', { class: 'inp', 'aria-label': 'Page' },
    h('option', { value: '' }, 'Choose a page'),
    pages.map((p) => h('option', { value: p.path, selected: start.kind === 'page' && p.path === start.value }, p.title)));
  const text = h('input', { class: 'inp', type: 'text', value: start.kind === 'page' ? '' : start.value, 'aria-label': 'Address', autocomplete: 'off', spellcheck: 'false' });
  const tab = h('input', { type: 'checkbox', checked: !!newWindow });
  const err = h('p', { class: 'fld-err', role: 'alert' });
  const placeholders = { web: 'https://example.org', email: 'name@example.org', phone: '(213) 555-0100' };

  const show = () => {
    const k = kind.value;
    pageSel.hidden = k !== 'page';
    text.hidden = k === 'page';
    text.placeholder = placeholders[k] || '';
    text.type = k === 'email' ? 'email' : k === 'phone' ? 'tel' : 'text';
  };
  const value = () => {
    const out = build(kind.value, kind.value === 'page' ? pageSel.value : text.value);
    if (out.error) return out;
    return { href: out.href, newWindow: tab.checked };
  };
  const changed = (final) => {
    const v = value();
    err.textContent = v.error && final ? v.error : '';
    if (!v.error && onChange) onChange(v);
  };
  kind.addEventListener('change', () => { show(); text.value = ''; err.textContent = ''; if (kind.value === 'page') changed(false); else text.focus(); });
  pageSel.addEventListener('change', () => changed(true));
  text.addEventListener('input', () => changed(false));
  text.addEventListener('change', () => changed(true));
  tab.addEventListener('change', () => changed(true));
  show();

  const el = h('div', { class: 'link-fields' },
    h('label', { class: 'lbl', for: `${idPrefix}-kind` }, 'Link to'),
    kind, pageSel, text, err,
    h('label', { class: 'check' }, tab, ' Open in a new tab'));
  return { el, value };
};
