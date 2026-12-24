// Text editing helpers: reading edited text back out of the preview, cleaning pasted text, and
// applying the site's text styles. Everything that leaves here goes through the same cleaner the
// Worker runs again before publishing.

import { sanitizeHtml } from '../render/sanitize.js';
import { esc } from '../render/util.js';

// The preview puts '/preview-media' in front of site links; saved text uses plain site paths.
const unbase = (html) => html.replace(/href="\/preview-media(\/[^"]*)?"/g, (m, p) => `href="${p || '/'}"`);

// Rich text as it should be saved: the wrappers the site adds for scaled lines and highlight
// shapes are taken off again.
export const readRich = (el) => {
  const c = el.cloneNode(true);
  c.querySelectorAll('.hl-layer').forEach((n) => n.remove());
  c.querySelectorAll('div.fit').forEach((box) => {
    const inner = box.querySelector(':scope > .fit-in > *');
    if (inner) { inner.classList.add('fit'); box.replaceWith(inner); } else box.replaceWith(...box.childNodes);
  });
  return sanitizeHtml(unbase(c.innerHTML));
};

export const readPlain = (el) => el.textContent.replace(/\s+/g, ' ').trim();

// Loose text and inline tags sitting straight in the box get a paragraph, so styles can apply.
export const ensureBlocks = (root) => {
  const doc = root.ownerDocument;
  let run = null;
  for (const n of [...root.childNodes]) {
    const inline = n.nodeType === 3 ? n.textContent.trim() !== '' || run : n.nodeType === 1 && /^(STRONG|EM|B|I|A|SPAN|BR)$/.test(n.tagName);
    if (inline) {
      if (!run) { run = doc.createElement('p'); n.before(run); }
      run.append(n);
    } else if (n.nodeType === 1) run = null;
  }
};

// ---------- pasting ----------

const BOLD = /font-weight:\s*(bold|[6-9]00)/i;
const ITALIC = /font-style:\s*italic/i;

// Pasted text keeps only its structure (paragraphs, headings, lists, links, bold, italic).
export const cleanPaste = (html) => {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const body = doc.body;
  // Google Docs wraps everything in a bold tag that is not bold.
  body.querySelectorAll('b[id^="docs-internal-guid"]').forEach((b) => b.replaceWith(...b.childNodes));
  for (const el of [...body.querySelectorAll('span, font')]) {
    const st = el.getAttribute('style') || '';
    let node = el;
    if (BOLD.test(st)) { const s = doc.createElement('strong'); s.append(...node.childNodes); node.replaceWith(s); node = s; }
    if (ITALIC.test(st)) { const e = doc.createElement('em'); e.append(...node.childNodes); node.replaceWith(e); node = e; }
    if (node === el) el.replaceWith(...el.childNodes);
  }
  body.querySelectorAll('h5, h6').forEach((h) => { const p = doc.createElement('p'); p.append(...h.childNodes); h.replaceWith(p); });
  for (const el of body.querySelectorAll('*')) {
    for (const a of [...el.attributes]) if (!(el.tagName === 'A' && a.name === 'href')) el.removeAttribute(a.name);
  }
  return sanitizeHtml(body.innerHTML);
};

export const plainToHtml = (text) => String(text).replace(/\r\n?/g, '\n').trim().split(/\n{2,}/)
  .map((para) => `<p>${esc(para).replace(/\n/g, '<br>')}</p>`).join('');

// ---------- selection that survives moving nodes ----------

export const saveRange = (win) => {
  const s = win.getSelection();
  if (!s || !s.rangeCount) return null;
  const r = s.getRangeAt(0);
  return { sc: r.startContainer, so: r.startOffset, ec: r.endContainer, eo: r.endOffset };
};

export const restoreRange = (win, saved, swap = new Map()) => {
  if (!saved) return;
  const r = win.document.createRange();
  try {
    r.setStart(swap.get(saved.sc) || saved.sc, saved.so);
    r.setEnd(swap.get(saved.ec) || saved.ec, saved.eo);
  } catch { return; }
  const s = win.getSelection();
  s.removeAllRanges();
  s.addRange(r);
};

// ---------- text styles ----------

export const STYLES = [
  { key: 'h1', label: 'Heading 1', tag: 'h1' },
  { key: 'h2', label: 'Heading 2', tag: 'h2' },
  { key: 'h3', label: 'Heading 3', tag: 'h3' },
  { key: 'h4', label: 'Heading 4', tag: 'h4' },
  { key: 'large', label: 'Large text', tag: 'p', cls: 't-large' },
  { key: 'normal', label: 'Normal text', tag: 'p' },
  { key: 'small', label: 'Small text', tag: 'p', cls: 't-small' },
];

const BLOCK_SEL = 'p, h1, h2, h3, h4';

// The paragraphs and headings the selection touches (or the one the cursor is in).
export const blocksInSelection = (win, root) => {
  const s = win.getSelection();
  if (!s || !s.rangeCount) return [];
  const r = s.getRangeAt(0);
  const start = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
  const own = start && start.closest(BLOCK_SEL);
  const list = [...root.querySelectorAll(BLOCK_SEL)].filter((el) => r.intersectsNode(el));
  if (own && root.contains(own) && !list.includes(own)) list.unshift(own);
  return list;
};

export const styleOf = (el) => {
  if (!el) return null;
  const tag = el.tagName.toLowerCase();
  if (tag !== 'p') return tag;
  if (el.classList.contains('t-large')) return 'large';
  if (el.classList.contains('t-small')) return 'small';
  return 'normal';
};

const retag = (el, tag, swap) => {
  if (el.tagName.toLowerCase() === tag) return el;
  const n = el.ownerDocument.createElement(tag);
  for (const a of el.attributes) n.setAttribute(a.name, a.value);
  n.append(...el.childNodes);
  el.replaceWith(n);
  swap.set(el, n);
  return n;
};

export const applyStyle = (win, root, key) => {
  const st = STYLES.find((x) => x.key === key);
  if (!st) return;
  ensureBlocks(root);
  const saved = saveRange(win);
  const swap = new Map();
  for (const el of blocksInSelection(win, root)) {
    // A scaled line keeps its wrapper; the style goes on the line inside it.
    const n = retag(el, st.tag, swap);
    n.classList.remove('t-large', 't-small');
    if (st.cls) n.classList.add(st.cls);
    if (!n.classList.length) n.removeAttribute('class');
  }
  restoreRange(win, saved, swap);
};

export const applyAlign = (win, root, align) => {
  ensureBlocks(root);
  const s = win.getSelection();
  const r = s && s.rangeCount ? s.getRangeAt(0) : null;
  const items = r ? [...root.querySelectorAll('li')].filter((el) => r.intersectsNode(el) && !el.querySelector(BLOCK_SEL)) : [];
  for (const el of [...blocksInSelection(win, root), ...items]) {
    el.style.textAlign = align === 'left' ? '' : align;
    if (!el.getAttribute('style')) el.removeAttribute('style');
  }
};

export const alignOf = (el) => (el && el.style.textAlign) || 'left';
