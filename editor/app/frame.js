// The page preview in the middle of the editor. Two frames take turns, so a redraw never flashes:
// the next version loads out of sight and replaces the current one once it is ready.

import { readRich, readPlain, ensureBlocks, cleanPaste, plainToHtml } from './text.js';
import { toast } from './dom.js';
import { Layout, LAYOUT_CSS, CONTROLS } from './layout.js';
import { blockPlacement } from '../render/blocks.js';
import { style } from '../render/util.js';

// Outlines and editing cues drawn inside the preview.
const FRAME_CSS = `
html.ed [data-ed-hover] { outline: 2px dashed rgba(37, 99, 235, .75) !important; outline-offset: -2px; }
html.ed .ed-sel { outline: 2px solid #2563eb !important; outline-offset: -2px; }
html.ed .ed-editing { outline: 2px solid #f59e0b !important; outline-offset: 3px; cursor: text; caret-color: auto; }
html.ed .ed-drop { outline: 4px dashed #16a34a !important; outline-offset: -4px; }
html.ed.ed-ro .fe-text .txt, html.ed.ed-ro [data-ed-item] * { cursor: default; }
html.ed .fe-text .txt, html.ed [data-ed="list-title"], html.ed .li-desc, html.ed .bn-desc, html.ed .li-title, html.ed .bn-title { cursor: text; }
html.ed a { cursor: inherit; }
html.ed .form input, html.ed .form textarea, html.ed .form select, html.ed .form button { pointer-events: none; }
html.ed img { -webkit-user-drag: none; user-select: none; }
html.ed .ed-editing a { cursor: text; }
`;

export const frameHead = () => `<style>${FRAME_CSS}${LAYOUT_CSS}</style>`;

const sectionsOf = (doc) => [...doc.querySelectorAll('main > section.sec')];

// What a click on the page points at, in terms of the page's data.
export const resolveTarget = (doc, t) => {
  if (!t || !t.closest) return null;
  const hdr = t.closest('header.hdr');
  if (hdr) return { kind: 'site', part: 'header' };
  if (t.closest('footer.ftr')) return { kind: 'site', part: 'footer' };
  const secEl = t.closest('main > section.sec');
  if (!secEl) return null;
  const s = sectionsOf(doc).indexOf(secEl);
  const blockEl = t.closest('.fe-block');
  const imgEl = t.closest('[data-ed-img]');
  if (imgEl) return { kind: 'gimg', s, id: blockEl ? blockEl.dataset.id : null, n: Number(imgEl.dataset.edImg) };
  const itemEl = t.closest('[data-ed-item]');
  if (itemEl) return { kind: 'item', s, n: Number(itemEl.dataset.edItem) };
  if (blockEl) return { kind: 'block', s, id: blockEl.dataset.id };
  return { kind: 'section', s };
};

export const elementFor = (doc, sel) => {
  if (!doc || !sel) return null;
  if (sel.kind === 'site') return doc.querySelector(sel.part === 'header' ? 'header.hdr' : 'footer.ftr');
  const secEl = sectionsOf(doc)[sel.s];
  if (!secEl) return null;
  if (sel.kind === 'section') return secEl;
  if (sel.kind === 'item') return secEl.querySelector(`[data-ed-item="${sel.n}"]:not(.is-copy)`);
  const blockEl = sel.id ? secEl.querySelector(`.fe-block[data-id="${CSS.escape(sel.id)}"]`) : null;
  if (sel.kind === 'block') return blockEl;
  if (sel.kind === 'gimg') return blockEl || secEl.querySelector(`[data-ed-img="${sel.n}"]`);
  return null;
};

// The words under a click that can be edited in place, and where they live in the page's data.
const editableAt = (doc, t) => {
  if (!t || !t.closest || !t.closest('main')) return null;
  const secEl = t.closest('main > section.sec');
  if (!secEl) return null;
  const s = sectionsOf(doc).indexOf(secEl);
  let el = t.closest('.fe-text .txt');
  if (el) return { el, kind: 'rich', owner: { kind: 'block', s, id: el.closest('.fe-block').dataset.id }, field: ['html'] };
  el = t.closest('[data-ed="list-title"]');
  if (el) return { el, kind: 'rich', owner: { kind: 'section', s }, field: ['list', 'title'] };
  const item = t.closest('[data-ed-item]');
  if (!item || item.classList.contains('is-copy')) return null;
  const owner = { kind: 'item', s, n: Number(item.dataset.edItem) };
  el = t.closest('.li-desc, .bn-desc');
  if (el) return { el, kind: 'rich', owner, field: ['description'] };
  el = t.closest('.li-title, .bn-title');
  if (el) return { el, kind: 'plain', owner, field: ['title'] };
  return null;
};

export class Frames {
  constructor(E, holder) {
    this.E = E;
    this.holder = holder;
    this.frames = [0, 1].map(() => {
      const f = document.createElement('iframe');
      f.className = 'frame';
      f.title = 'Page preview';
      holder.append(f);
      return f;
    });
    this.active = null;
    this.token = 0;
    this.hoverEl = null;
    this.layout = new Layout(E);
  }

  get el() { return this.active; }
  get doc() { return this.active && this.active.contentDocument; }
  get win() { return this.active && this.active.contentWindow; }

  show(html, { keepScroll = true } = {}) {
    const token = ++this.token;
    const next = this.frames.find((f) => f !== this.active);
    const y = keepScroll && this.win ? this.win.scrollY : 0;
    return new Promise((resolve) => {
      const ready = () => {
        if (token !== this.token) return resolve(false);
        next.contentWindow.scrollTo(0, y);
        // The editor's own timing: browsers pause animation frames inside a hidden frame.
        requestAnimationFrame(() => requestAnimationFrame(() => {
          if (token !== this.token) return resolve(false);
          const prev = this.active;
          this.active = next;
          next.classList.add('is-active');
          if (prev) {
            prev.classList.remove('is-active');
            prev.removeAttribute('srcdoc');
          }
          this.wire(next.contentWindow, next.contentDocument);
          resolve(true);
        }));
      };
      next.addEventListener('ed-ready', ready, { once: true });
      next.srcdoc = html;
    });
  }

  relayout() { if (this.win) this.win.dispatchEvent(new Event('resize')); }

  drawSelection() {
    const doc = this.doc;
    if (!doc) return;
    doc.querySelectorAll('.ed-sel').forEach((n) => n.classList.remove('ed-sel'));
    const el = elementFor(doc, this.E.S.sel);
    if (el) el.classList.add('ed-sel');
    doc.documentElement.classList.toggle('ed-ro', !this.E.canEdit());
    this.layout.draw();
  }

  scrollToSelection() {
    const el = elementFor(this.doc, this.E.S.sel);
    if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  // Swaps one grid block for a fresh copy drawn from its data, without redrawing the page.
  replaceBlock(s, blockHtml, id) {
    const doc = this.doc;
    const secEl = doc && sectionsOf(doc)[s];
    const old = secEl && secEl.querySelector(`.fe-block[data-id="${CSS.escape(id)}"]`);
    if (!old) return false;
    const tpl = doc.createElement('template');
    tpl.innerHTML = blockHtml;
    const fresh = tpl.content.firstElementChild;
    fresh.classList.add('is-in');
    old.replaceWith(fresh);
    this.drawSelection();
    this.relayout();
    return true;
  }

  // After a block moves, resizes or changes its stacking order: sets each block's place in a
  // section from the data, the same way the site's render code writes it.
  applyPlaces(s, section) {
    const doc = this.doc;
    const secEl = doc && sectionsOf(doc)[s];
    const fe = secEl && secEl.querySelector('.fe');
    if (!fe || !section || !section.grid) return false;
    const els = section.blocks.map((b) => [b, fe.querySelector(`:scope > .fe-block[data-id="${CSS.escape(b.id)}"]`)]);
    if (els.some(([, el]) => !el) || fe.querySelectorAll(':scope > .fe-block').length !== els.length) return false;
    for (const [b, el] of els) el.setAttribute('style', style(blockPlacement(b.layout)));
    fe.style.setProperty('--rows-m', String(section.grid.rows.mobile));
    fe.style.setProperty('--rows-d', String(section.grid.rows.desktop));
    this.relayout();
    this.drawSelection();
    return true;
  }

  // Starts typing in a text block, for example one just added.
  editBlockText(s, id, { selectAll = false } = {}) {
    const doc = this.doc;
    const secEl = doc && sectionsOf(doc)[s];
    const el = secEl && secEl.querySelector(`.fe-block[data-id="${CSS.escape(id)}"] .txt`);
    if (!el || !this.E.canEdit()) return;
    this.active.focus();
    this.startEdit({ el, kind: 'rich', owner: { kind: 'block', s, id }, field: ['html'] });
    el.focus();
    if (selectAll) {
      const r = doc.createRange();
      r.selectNodeContents(el);
      const ws = doc.defaultView.getSelection();
      ws.removeAllRanges();
      ws.addRange(r);
    }
    this.E.toolbar.place();
  }

  setHover(el) {
    if (this.hoverEl === el) return;
    if (this.hoverEl) this.hoverEl.removeAttribute('data-ed-hover');
    this.hoverEl = el;
    if (el) el.setAttribute('data-ed-hover', '');
  }

  // ---------- events inside the preview ----------

  wire(win, doc) {
    const E = this.E;
    doc.documentElement.classList.add('ed');
    // The layout layer listens first, so a drag on a handle never starts typing.
    this.layout.attach(win, doc);
    this.hoverEl = null;
    this.drawSelection();

    win.addEventListener('pointerover', (e) => {
      if (E.S.editing && E.S.editing.el.contains(e.target)) return this.setHover(null);
      const sel = resolveTarget(doc, e.target);
      this.setHover(sel ? elementFor(doc, sel) : null);
    });
    doc.documentElement.addEventListener('pointerleave', () => this.setHover(null));

    // Start editing on pointerdown, so the browser puts the cursor where the person pressed.
    win.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest(CONTROLS)) return;
      const ed = E.canEdit() ? editableAt(doc, e.target) : null;
      if (E.S.editing && (!ed || ed.el !== E.S.editing.el)) E.commitEdit();
      if (ed && (!E.S.editing || E.S.editing.el !== ed.el)) this.startEdit(ed);
    }, true);

    win.addEventListener('click', (e) => {
      if (e.target.closest(CONTROLS)) return;
      const a = e.target.closest('a');
      if (a) e.preventDefault();
      e.stopPropagation();
      const ed = E.S.editing;
      if (ed && ed.el.contains(e.target)) {
        // If the cursor did not land, put it where the click was.
        if (doc.activeElement !== ed.el) {
          ed.el.focus();
          placeCaret(doc, e.clientX, e.clientY);
        }
        return;
      }
      E.select(resolveTarget(doc, e.target));
    }, true);

    // No form in the preview ever sends anything.
    win.addEventListener('submit', (e) => { e.preventDefault(); e.stopImmediatePropagation(); }, true);

    win.addEventListener('keydown', (e) => {
      const mod = e.metaKey || e.ctrlKey;
      const ed = E.S.editing;
      if (ed) {
        if (e.key === 'Escape') { e.preventDefault(); E.commitEdit(); return; }
        if (ed.kind === 'plain' && e.key === 'Enter') { e.preventDefault(); E.commitEdit(); return; }
        if (mod && e.key.toLowerCase() === 'k' && ed.kind === 'rich') { e.preventDefault(); E.toolbar.link(); }
        return;
      }
      if (this.layout.key(e)) return;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) E.redo(); else E.undo(); }
      else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); E.redo(); }
      else if (e.key === 'Escape') E.select(null);
    });

    win.addEventListener('scroll', () => E.toolbar.place(), { passive: true });
    win.addEventListener('resize', () => E.toolbar.place());

    // Dropping a photo file onto a photo on the page replaces it.
    const dropTarget = (t) => {
      const sel = resolveTarget(doc, t);
      const path = sel && E.photoPathFor(sel);
      return path ? { sel, path, el: elementFor(doc, sel) } : null;
    };
    let dropEl = null;
    const clearDrop = () => { if (dropEl) dropEl.classList.remove('ed-drop'); dropEl = null; };
    doc.addEventListener('dragover', (e) => {
      if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
      e.preventDefault();
      const d = E.canEdit() ? dropTarget(e.target) : null;
      e.dataTransfer.dropEffect = d ? 'copy' : 'none';
      if (d && d.el !== dropEl) { clearDrop(); dropEl = d.el; if (dropEl) dropEl.classList.add('ed-drop'); }
      if (!d) clearDrop();
    });
    doc.addEventListener('dragleave', (e) => { if (!e.relatedTarget) clearDrop(); });
    doc.addEventListener('drop', (e) => {
      e.preventDefault();
      clearDrop();
      const file = e.dataTransfer && e.dataTransfer.files[0];
      const d = E.canEdit() && file ? dropTarget(e.target) : null;
      if (!d) { if (file) toast('Drop the photo onto a photo on the page to replace it.'); return; }
      E.select(d.sel);
      E.replacePhoto(d.path, file);
    });
  }

  // ---------- editing words in place ----------

  startEdit(ed) {
    const E = this.E;
    const doc = this.doc;
    const el = ed.el;
    if (ed.kind === 'rich') ensureBlocks(el);
    if (ed.kind === 'plain') {
      try { el.contentEditable = 'plaintext-only'; } catch { el.contentEditable = 'true'; }
      if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
    } else el.contentEditable = 'true';
    el.spellcheck = true;
    el.classList.add('ed-editing');
    doc.execCommand('defaultParagraphSeparator', false, 'p');
    doc.execCommand('styleWithCSS', false, false);
    const read = () => (ed.kind === 'rich' ? readRich(el) : readPlain(el));
    const ac = new AbortController();
    const on = { signal: ac.signal };
    const state = { ...ed, read, start: read(), synced: null, holding: false, ac };
    state.synced = state.start;
    E.S.editing = state;
    E.breakUndo();
    E.select(ed.owner, { keepEditing: true });
    this.setHover(null);

    let t;
    el.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => E.syncEdit(), 700); }, on);
    ac.signal.addEventListener('abort', () => clearTimeout(t));
    el.addEventListener('blur', () => {
      setTimeout(() => {
        const cur = E.S.editing;
        if (!cur || cur.el !== el || cur.holding) return;
        // The whole window lost focus (another app or tab): keep editing.
        if (doc.activeElement === el && !document.hasFocus()) return;
        E.commitEdit();
      }, 0);
    }, on);
    el.addEventListener('paste', (e) => {
      e.preventDefault();
      const dt = e.clipboardData;
      if (!dt) return;
      if (ed.kind === 'plain') {
        doc.execCommand('insertText', false, dt.getData('text/plain').replace(/\s+/g, ' '));
        return;
      }
      const html = dt.getData('text/html');
      const clean = html ? cleanPaste(html) : plainToHtml(dt.getData('text/plain'));
      if (clean) doc.execCommand('insertHTML', false, clean);
    }, on);
    el.addEventListener('drop', (e) => { if (e.dataTransfer && e.dataTransfer.types.includes('text/html')) e.preventDefault(); }, on);
    E.toolbar.show(state);
  }

  stopEdit(state) {
    const el = state.el;
    state.ac.abort();
    el.removeAttribute('contenteditable');
    el.removeAttribute('spellcheck');
    el.classList.remove('ed-editing');
    if (!el.getAttribute('class')) el.removeAttribute('class');
  }
}

const placeCaret = (doc, x, y) => {
  let r = null;
  if (doc.caretPositionFromPoint) {
    const p = doc.caretPositionFromPoint(x, y);
    if (p) { r = doc.createRange(); r.setStart(p.offsetNode, p.offset); }
  } else if (doc.caretRangeFromPoint) r = doc.caretRangeFromPoint(x, y);
  if (!r) return;
  r.collapse(true);
  const s = doc.defaultView.getSelection();
  s.removeAllRanges();
  s.addRange(r);
};
