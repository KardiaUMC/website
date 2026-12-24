// Moving, resizing and adding, drawn on a layer inside the page preview. Everything here works in
// the preview's own pixels, so the shrunken Desktop view (see fitStage in editor.js) needs no
// extra math. Blocks snap to the grid lines the browser actually drew for the section.

import { MAX_ROW_LINE } from './blueprints.js';

// The site's own controls (slideshow arrows, menu folders) keep working in the preview.
export const CONTROLS = '.car-prev, .car-next, .bn-prev, .bn-next, .gs-prev, .gs-next, .gs-thumb, .nav-folder-title, .burger, [data-folder], [data-back]';

export const LAYOUT_CSS = `
.ed-layer { position: absolute; left: 0; top: 0; width: 0; height: 0; z-index: 2147483000; pointer-events: none;
  font: 600 13px/1 system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #fff; letter-spacing: 0; text-transform: none; }
.ed-layer * { box-sizing: border-box; }
.ed-layer [hidden] { display: none !important; }
.ed-box { position: absolute; pointer-events: none; }
.ed-h { position: absolute; width: 14px; height: 14px; margin: -7px 0 0 -7px; background: #fff; border: 2px solid #2563eb; border-radius: 3px; pointer-events: auto; touch-action: none; }
.ed-h[data-h="nw"] { left: 0; top: 0; cursor: nwse-resize; }
.ed-h[data-h="n"] { left: 50%; top: 0; cursor: ns-resize; }
.ed-h[data-h="ne"] { left: 100%; top: 0; cursor: nesw-resize; }
.ed-h[data-h="e"] { left: 100%; top: 50%; cursor: ew-resize; }
.ed-h[data-h="se"] { left: 100%; top: 100%; cursor: nwse-resize; }
.ed-h[data-h="s"] { left: 50%; top: 100%; cursor: ns-resize; }
.ed-h[data-h="sw"] { left: 0; top: 100%; cursor: nesw-resize; }
.ed-h[data-h="w"] { left: 0; top: 50%; cursor: ew-resize; }
.ed-move { position: absolute; left: -2px; bottom: 100%; display: flex; align-items: center; gap: 5px; height: 28px; margin: 0; padding: 0 10px 0 7px;
  border: 0; border-radius: 6px 6px 0 0; background: #2563eb; color: #fff; font: inherit; pointer-events: auto; cursor: grab; touch-action: none; user-select: none; white-space: nowrap; }
.ed-move svg { width: 14px; height: 14px; display: block; }
.ed-box.is-inside .ed-move { bottom: auto; top: 4px; left: 4px; border-radius: 6px; }
.ed-box.is-edge-l .ed-h[data-h$="w"] { margin-left: 2px; }
.ed-box.is-edge-r .ed-h[data-h$="e"] { margin-left: -16px; }
.ed-box.is-edge-l .ed-move { left: 2px; }
.ed-grid { position: absolute; pointer-events: none; }
.ed-col { position: absolute; top: 0; bottom: 0; background: rgba(37, 99, 235, .08); box-shadow: inset 1px 0 rgba(37, 99, 235, .25), inset -1px 0 rgba(37, 99, 235, .25); }
.ed-col.is-margin { background: rgba(37, 99, 235, .03); }
.ed-row { position: absolute; left: 0; right: 0; height: 0; border-top: 1px dashed rgba(37, 99, 235, .3); }
.ed-guide { position: absolute; background: #db2777; pointer-events: none; }
.ed-size { position: absolute; padding: 6px 9px; background: #1d2433; border-radius: 6px; white-space: nowrap; pointer-events: none; }
.ed-pill { position: absolute; display: flex; align-items: center; gap: 6px; height: 34px; margin: 0; padding: 0 16px 0 12px; border: 0; border-radius: 99px;
  background: #2563eb; color: #fff; font: inherit; box-shadow: 0 4px 14px rgba(0, 0, 0, .28); pointer-events: auto; cursor: pointer; white-space: nowrap; }
.ed-pill:hover { background: #1a43b4; }
.ed-pill svg { width: 16px; height: 16px; display: block; }
.ed-add-sec { transform: translate(-50%, -50%); }
.ed-add-blk { transform: translate(-50%, -50%); }
.ed-sec-line { position: absolute; height: 0; border-top: 2px solid #2563eb; pointer-events: none; }
.ed-empty { position: absolute; display: grid; place-items: center; padding: 12px; border: 2px dashed rgba(37, 99, 235, .55); border-radius: 8px;
  background: rgba(255, 255, 255, .7); color: #1d2433; text-align: center; line-height: 1.4; pointer-events: none; }
html.ed-dragging, html.ed-dragging * { cursor: grabbing !important; user-select: none !important; }
html.ed-resizing, html.ed-resizing * { user-select: none !important; }
html.ed.ed-lay main .fe-block:not(.fe-text) { cursor: move; }
html.ed.ed-lay main .fe-block:not(.fe-text) :is(.car-prev, .car-next, .gs-prev, .gs-next, .gs-thumb) { cursor: pointer; }
`;

const GRIP = '<svg viewBox="0 0 16 16" aria-hidden="true"><g fill="currentColor"><circle cx="5" cy="3" r="1.4"/><circle cx="11" cy="3" r="1.4"/><circle cx="5" cy="8" r="1.4"/><circle cx="11" cy="8" r="1.4"/><circle cx="5" cy="13" r="1.4"/><circle cx="11" cy="13" r="1.4"/></g></svg>';
const PLUS = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v12M2 8h12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const sectionsOf = (doc) => [...doc.querySelectorAll('main > section.sec')];
const sameArea = (a, b) => a.col[0] === b.col[0] && a.col[1] === b.col[1] && a.row[0] === b.row[0] && a.row[1] === b.row[1];

// The grid of one section as the browser drew it, in page pixels. Rows past the last one are
// assumed to be the smallest row size, which is what an empty row gets.
export const measure = (win, fe) => {
  const cs = win.getComputedStyle(fe);
  const cols = cs.gridTemplateColumns.split(' ').map(parseFloat).filter((n) => !Number.isNaN(n));
  const rows = cs.gridTemplateRows.split(' ').map(parseFloat).filter((n) => !Number.isNaN(n));
  const cg = parseFloat(cs.columnGap) || 0;
  const rg = parseFloat(cs.rowGap) || 0;
  const r = fe.getBoundingClientRect();
  const left = r.left + win.scrollX;
  const top = r.top + win.scrollY;
  const cx = [];
  let x = left;
  cols.forEach((w, i) => { cx[i + 1] = x; x += w + cg; });
  const ry = [];
  let y = top;
  rows.forEach((hgt, i) => { ry[i + 1] = y; y += hgt + rg; });
  const N = cols.length;
  const R = rows.length;
  const minRow = R ? Math.min(...rows) : 24;
  const afterRows = R ? ry[R] + rows[R - 1] + rg : top;
  const g = {
    N, R, cols, rows, cg, rg, left, top, width: r.width, minRow,
    colStart: (i) => cx[clamp(i, 1, N)],
    colEnd: (i) => cx[clamp(i, 1, N)] + cols[clamp(i, 1, N) - 1],
    rowStart: (i) => (i <= R ? ry[i] : afterRows + (i - R - 1) * (minRow + rg)),
    rowEnd: (i) => (i <= R ? ry[i] + rows[i - 1] : g.rowStart(i) + minRow),
  };
  // How many rows tall one content column is: keeps a new photo's shape.
  const contentCol = cols[Math.min(1, N - 1)] || cols[0] || 1;
  g.pitch = (contentCol + cg) / (minRow + rg);
  return g;
};

// The index in lo..hi whose line is nearest to pos.
const nearest = (lineAt, pos, lo, hi) => {
  let best = lo;
  let d = Infinity;
  for (let i = lo; i <= hi; i++) {
    const e = Math.abs(lineAt(i) - pos);
    if (e < d) { d = e; best = i; }
  }
  return best;
};

// The grid cell under a point.
const cellAt = (g, x, y) => {
  let col = 1;
  for (let i = 1; i <= g.N; i++) if (g.colStart(i) <= x) col = i;
  let row = 1;
  for (let i = 1; i < MAX_ROW_LINE; i++) { if (g.rowStart(i) <= y) row = i; else break; }
  return { col, row };
};

export class Layout {
  constructor(E) {
    this.E = E;
    this.win = null;
    this.doc = null;
    this.op = null;
    this.pending = null;
    this.eat = false;
    this.secIndex = 0;
  }

  bp() { return this.win && this.win.matchMedia('(min-width: 768px)').matches ? 'desktop' : 'mobile'; }

  pt(e) { return { x: e.clientX + this.win.scrollX, y: e.clientY + this.win.scrollY }; }

  // Grid measurements of a section on the layout being shown, for placing new blocks.
  measureSection(s) {
    const secEl = this.doc && sectionsOf(this.doc)[s];
    const fe = secEl && secEl.querySelector('.fe');
    return fe ? measure(this.win, fe) : null;
  }

  // ---------- setting up a new preview ----------

  attach(win, doc) {
    if (this.op) this.end(false);
    this.op = null;
    this.pending = null;
    this.win = win;
    this.doc = doc;
    const mk = (cls, parent, tag = 'div') => {
      const n = doc.createElement(tag);
      n.className = cls;
      parent.append(n);
      return n;
    };
    const layer = mk('ed-layer', doc.body);
    this.layer = layer;
    this.box = mk('ed-box', layer);
    for (const hd of HANDLES) {
      const n = mk('ed-h', this.box);
      n.dataset.h = hd;
      n.title = 'Drag to resize';
    }
    this.moveTab = mk('ed-move', this.box, 'button');
    this.moveTab.type = 'button';
    this.moveTab.title = 'Drag to move this block';
    this.moveTab.innerHTML = `${GRIP}<span>Move</span>`;
    this.gridEl = mk('ed-grid', layer);
    this.guides = mk('ed-guides', layer);
    this.sizeEl = mk('ed-size', layer);
    this.secLine = mk('ed-sec-line', layer);
    this.addSec = mk('ed-pill ed-add-sec', layer, 'button');
    this.addSec.type = 'button';
    this.addSec.innerHTML = `${PLUS}<span>Add section</span>`;
    this.addBlk = mk('ed-pill ed-add-blk', layer, 'button');
    this.addBlk.type = 'button';
    this.addBlk.innerHTML = `${PLUS}<span>Add block</span>`;
    this.empties = mk('ed-empties', layer);
    for (const n of [this.box, this.gridEl, this.sizeEl, this.secLine, this.addSec, this.addBlk]) n.hidden = true;

    win.addEventListener('pointerdown', (e) => this.down(e), true);
    win.addEventListener('pointermove', (e) => this.move(e));
    win.addEventListener('pointerup', (e) => this.up(e), true);
    win.addEventListener('pointercancel', () => { this.pending = null; if (this.op) this.end(false); });
    win.addEventListener('click', (e) => this.click(e), true);
    doc.documentElement.addEventListener('pointerleave', () => { if (!this.op) this.hideAddSection(); });
    const main = doc.querySelector('main');
    if (main && win.ResizeObserver) new win.ResizeObserver(() => this.draw()).observe(main);
    this.draw();
  }

  // ---------- drawing what is selected ----------

  draw() {
    if (!this.doc || this.op) return;
    const E = this.E;
    const S = E.S;
    const can = E.canLayout();
    this.doc.documentElement.classList.toggle('ed-lay', can);
    const sel = S.sel;
    const el = can && sel && sel.kind === 'block' ? this.blockEl(sel) : null;
    this.box.hidden = !el;
    if (el) this.placeBox(el);
    const ap = S.addPoint;
    const showAdd = !!(can && sel && sel.kind === 'section' && ap && ap.s === sel.s && ap.bp === this.bp()
      && S.page.sections[sel.s] && S.page.sections[sel.s].type === 'grid');
    this.addBlk.hidden = !showAdd;
    if (showAdd) {
      // Centered on the click, but never past the sides of the page.
      const half = this.addBlk.offsetWidth / 2 + 8;
      const w = this.doc.documentElement.clientWidth;
      this.addBlk.style.left = `${clamp(ap.x, this.win.scrollX + half, this.win.scrollX + w - half)}px`;
      this.addBlk.style.top = `${ap.y}px`;
    }
    if (!can) this.hideAddSection();
    this.drawEmpties(can);
  }

  blockEl(sel) {
    const secEl = sectionsOf(this.doc)[sel.s];
    return secEl && sel.id ? secEl.querySelector(`.fe-block[data-id="${CSS.escape(sel.id)}"]`) : null;
  }

  placeBox(el) {
    const r = el.getBoundingClientRect();
    const top = r.top + this.win.scrollY;
    Object.assign(this.box.style, { left: `${r.left + this.win.scrollX}px`, top: `${top}px`, width: `${r.width}px`, height: `${r.height}px` });
    // No room above the block (the top of the page): the Move tab goes inside it.
    this.box.classList.toggle('is-inside', top < 34);
    // Handles on a block that reaches the side of the page move inside it, so they stay whole.
    const w = this.doc.documentElement.clientWidth;
    this.box.classList.toggle('is-edge-l', r.left < 8);
    this.box.classList.toggle('is-edge-r', r.right > w - 8);
    return r;
  }

  // Where the Move tab starts, so the formatting bar can sit above it instead of covering it.
  tabTop() {
    if (!this.box || this.box.hidden || this.box.classList.contains('is-inside')) return null;
    return this.moveTab.getBoundingClientRect().top;
  }

  // An empty grid section says how to fill it.
  drawEmpties(can) {
    this.empties.replaceChildren();
    if (!can) return;
    sectionsOf(this.doc).forEach((secEl, s) => {
      const sec = this.E.S.page.sections[s];
      if (!sec || sec.type !== 'grid' || (sec.blocks || []).length) return;
      const fe = secEl.querySelector('.fe');
      if (!fe) return;
      const r = fe.getBoundingClientRect();
      const n = this.doc.createElement('div');
      n.className = 'ed-empty';
      n.textContent = 'This section is empty. Click a spot in it, then press Add block.';
      Object.assign(n.style, { left: `${r.left + this.win.scrollX + 24}px`, top: `${r.top + this.win.scrollY + 8}px`, width: `${Math.max(120, r.width - 48)}px`, height: `${Math.max(60, r.height - 16)}px` });
      this.empties.append(n);
    });
  }

  hideAddSection() {
    if (!this.addSec) return;
    this.addSec.hidden = true;
    this.secLine.hidden = true;
  }

  // The Add section button shows on the line between two sections under the pointer.
  sectionButton(e) {
    const E = this.E;
    if (!E.canLayout() || e.pointerType === 'touch') return this.hideAddSection();
    if (this.layer.contains(e.target)) return undefined;
    const doc = this.doc;
    const main = doc.querySelector('main');
    if (!main) return undefined;
    const y = e.clientY + this.win.scrollY;
    const sy = this.win.scrollY;
    const secs = sectionsOf(doc);
    const mr = main.getBoundingClientRect();
    // The lines between sections and below the last one. The top of the first section sits under
    // the header, so adding a section there goes through the first section's panel instead.
    const lines = secs.slice(1).map((sec, i) => ({ i: i + 1, y: sec.getBoundingClientRect().top + sy }));
    if (secs.length) lines.push({ i: secs.length, y: secs.at(-1).getBoundingClientRect().bottom + sy });
    else lines.push({ i: 0, y: mr.top + sy + 40 });
    let best = null;
    for (const l of lines) {
      const d = Math.abs(l.y - y);
      if (d < 24 && (!best || d < best.d)) best = { ...l, d };
    }
    if (!best) return this.hideAddSection();
    this.secIndex = best.i;
    this.addSec.hidden = false;
    this.secLine.hidden = false;
    Object.assign(this.addSec.style, { left: `${mr.left + this.win.scrollX + mr.width / 2}px`, top: `${best.y}px` });
    Object.assign(this.secLine.style, { left: `${mr.left + this.win.scrollX}px`, top: `${best.y - 1}px`, width: `${mr.width}px` });
    return undefined;
  }

  // ---------- pointer ----------

  down(e) {
    this.eat = false;
    this.pending = null;
    if (e.button !== 0) return;
    const E = this.E;
    const t = e.target;
    if (this.layer.contains(t)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (E.S.editing) E.commitEdit();
      const hd = t.closest('[data-h]');
      if (hd || t.closest('.ed-move')) this.begin(e, hd ? hd.dataset.h : 'move');
      return;
    }
    E.S.addPoint = null;
    if (!E.canLayout() || !t.closest) return;
    const secEl = t.closest('main > section.sec');
    if (!secEl || t.closest(CONTROLS)) return;
    const blockEl = t.closest('.fe-block');
    if (blockEl) {
      // Text blocks are for typing: they move by their Move tab. Other blocks move by dragging.
      if (!blockEl.classList.contains('fe-text')) this.pending = { e, blockEl, x: e.clientX, y: e.clientY };
      return;
    }
    const fe = secEl.querySelector('.fe');
    if (!fe || t.closest('[data-ed-item], [data-ed-img], [data-ed]')) return;
    const g = measure(this.win, fe);
    const p = this.pt(e);
    const cell = cellAt(g, p.x, p.y);
    E.S.addPoint = { s: sectionsOf(this.doc).indexOf(secEl), bp: this.bp(), col: cell.col, row: cell.row, x: p.x, y: p.y, pitch: g.pitch };
  }

  move(e) {
    if (this.op) {
      this.op.last = { clientX: e.clientX, clientY: e.clientY };
      this.update();
      this.autoScroll();
      return;
    }
    if (this.pending) {
      const p = this.pending;
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 5) {
        this.pending = null;
        this.begin(p.e, 'move', p.blockEl);
        if (this.op) { this.op.last = { clientX: e.clientX, clientY: e.clientY }; this.update(); }
      }
      return;
    }
    if (!e.buttons) this.sectionButton(e);
  }

  up() {
    this.pending = null;
    if (this.op) this.end(true);
  }

  click(e) {
    if (this.eat) {
      this.eat = false;
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (!this.layer || !this.layer.contains(e.target)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.target.closest('.ed-add-sec')) { this.hideAddSection(); this.E.addSection(this.secIndex); }
    else if (e.target.closest('.ed-add-blk')) this.E.addBlock(this.E.S.addPoint ? this.E.S.addPoint.s : this.E.S.sel.s);
  }

  // ---------- dragging and resizing ----------

  begin(e, mode, blockEl = null) {
    const E = this.E;
    if (!E.canLayout()) return;
    if (blockEl) {
      const s = sectionsOf(this.doc).indexOf(blockEl.closest('main > section.sec'));
      const sel = { kind: 'block', s, id: blockEl.dataset.id };
      const cur = E.S.sel;
      if (!(cur && cur.kind === 'block' && cur.s === s && cur.id === sel.id)) E.select(sel);
    }
    const sel = E.S.sel;
    if (!sel || sel.kind !== 'block') return;
    const el = this.blockEl(sel);
    const block = E.at(E.pathFor(sel));
    const section = E.S.page.sections[sel.s];
    const bp = this.bp();
    if (!el || !block || !block.layout[bp] || !section || !section.grid) return;
    const k = bp === 'desktop' ? 'd' : 'm';
    const fe = el.parentElement;
    const L0 = structuredClone(block.layout[bp]);
    const rows0 = section.grid.rows[bp];
    this.op = {
      mode, sel, el, fe, bp, k, L0, L: L0, rows0, rows: rows0,
      g: measure(this.win, fe),
      start: this.pt(e),
      last: { clientX: e.clientX, clientY: e.clientY },
      area0: el.style.getPropertyValue(`--${k}-area`),
      feRows0: fe.style.getPropertyValue(`--rows-${k}`),
      others: section.blocks.filter((b) => b.id !== sel.id && b.layout[bp]).map((b) => ({ b, el: fe.querySelector(`:scope > .fe-block[data-id="${CSS.escape(b.id)}"]`) })).filter((x) => x.el),
      v: 0,
      raf: 0,
      moved: false,
    };
    try { this.doc.documentElement.setPointerCapture(e.pointerId); } catch { /* the pointer is already up */ }
    this.doc.documentElement.classList.add(mode === 'move' ? 'ed-dragging' : 'ed-resizing');
    const s = this.doc.getSelection();
    if (s) s.removeAllRanges();
    this.hideAddSection();
    this.addBlk.hidden = true;
    this.escKey = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); this.end(false); } };
    this.win.addEventListener('keydown', this.escKey, true);
    window.addEventListener('keydown', this.escKey, true);
    this.drawGrid();
    this.update();
  }

  update() {
    const op = this.op;
    if (!op) return;
    const p = this.pt(op.last);
    const dx = p.x - op.start.x;
    const dy = p.y - op.start.y;
    const { g, L0, mode } = op;
    let [c0, c1] = L0.col;
    let [r0, r1] = L0.row;
    if (mode === 'move') {
      const sc = c1 - c0;
      const sr = r1 - r0;
      c0 = nearest(g.colStart, g.colStart(L0.col[0]) + dx, 1, g.N + 1 - sc);
      c1 = c0 + sc;
      r0 = nearest(g.rowStart, g.rowStart(L0.row[0]) + dy, 1, MAX_ROW_LINE - sr);
      r1 = r0 + sr;
    } else {
      // A side handle moves one edge; a corner moves two. Edges land on grid lines.
      if (mode.includes('e')) c1 = 1 + nearest(g.colEnd, g.colEnd(L0.col[1] - 1) + dx, c0, g.N);
      if (mode.includes('w')) c0 = nearest(g.colStart, g.colStart(L0.col[0]) + dx, 1, c1 - 1);
      if (mode.includes('s')) r1 = 1 + nearest(g.rowEnd, g.rowEnd(L0.row[1] - 1) + dy, r0, MAX_ROW_LINE - 1);
      if (mode.includes('n')) r0 = nearest(g.rowStart, g.rowStart(L0.row[0]) + dy, 1, r1 - 1);
    }
    const L = { ...L0, col: [c0, c1], row: [r0, r1] };
    // The section grows when a block reaches past its last row.
    const rows = Math.max(op.rows0, r1 - 1);
    if (op.moved && sameArea(L, op.L) && rows === op.rows) return;
    op.moved = op.moved || !sameArea(L, L0);
    const grew = rows !== op.rows;
    op.L = L;
    op.rows = rows;
    op.el.style.setProperty(`--${op.k}-area`, `${r0}/${c0}/${r1}/${c1}`);
    op.fe.style.setProperty(`--rows-${op.k}`, String(rows));
    if (grew) this.drawGrid();
    const r = this.placeBox(op.el);
    this.drawGuides(L, r);
    this.drawSize(L, r);
  }

  autoScroll() {
    const op = this.op;
    if (!op) return;
    const y = op.last.clientY;
    const H = this.win.innerHeight;
    const edge = 56;
    op.v = y > H - edge ? Math.min(26, (y - (H - edge)) / 2) : y < edge && this.win.scrollY > 0 ? -Math.min(26, (edge - y) / 2) : 0;
    if (!op.v || op.raf) return;
    const step = () => {
      const o = this.op;
      if (!o || !o.v) { if (o) o.raf = 0; return; }
      this.win.scrollBy(0, o.v);
      this.update();
      o.raf = this.win.requestAnimationFrame(step);
    };
    op.raf = this.win.requestAnimationFrame(step);
  }

  end(commit) {
    const op = this.op;
    if (!op) return;
    this.op = null;
    if (op.raf) this.win.cancelAnimationFrame(op.raf);
    this.win.removeEventListener('keydown', this.escKey, true);
    window.removeEventListener('keydown', this.escKey, true);
    this.doc.documentElement.classList.remove('ed-dragging', 'ed-resizing');
    this.gridEl.hidden = true;
    this.sizeEl.hidden = true;
    this.guides.replaceChildren();
    const changed = !sameArea(op.L, op.L0) || op.rows !== op.rows0;
    // The click that ends a drag must not select something else.
    this.eat = true;
    setTimeout(() => { this.eat = false; }, 0);
    if (commit && changed) {
      const { s, id } = op.sel;
      this.E.change((page) => {
        const sec = page.sections[s];
        const b = sec.blocks.find((x) => x.id === id);
        b.layout[op.bp] = op.L;
        sec.grid.rows[op.bp] = op.rows;
      }, { refresh: { places: s } });
      return;
    }
    if (op.area0) op.el.style.setProperty(`--${op.k}-area`, op.area0); else op.el.style.removeProperty(`--${op.k}-area`);
    if (op.feRows0) op.fe.style.setProperty(`--rows-${op.k}`, op.feRows0); else op.fe.style.removeProperty(`--rows-${op.k}`);
    this.draw();
  }

  // The section's columns and rows, shown while a block moves.
  drawGrid() {
    const op = this.op;
    const { g } = op;
    const n = this.gridEl;
    n.replaceChildren();
    const top = g.top;
    const bottom = g.rowEnd(Math.max(op.rows, 1));
    Object.assign(n.style, { left: `${g.left}px`, top: `${top}px`, width: `${g.width}px`, height: `${bottom - top}px` });
    for (let i = 1; i <= g.N; i++) {
      const c = this.doc.createElement('div');
      c.className = `ed-col${i === 1 || i === g.N ? ' is-margin' : ''}`;
      Object.assign(c.style, { left: `${g.colStart(i) - g.left}px`, width: `${g.cols[i - 1]}px` });
      n.append(c);
    }
    for (let i = 2; i <= op.rows; i++) {
      const r = this.doc.createElement('div');
      r.className = 'ed-row';
      r.style.top = `${g.rowStart(i) - top - g.rg / 2}px`;
      n.append(r);
    }
    n.hidden = false;
  }

  // Pink lines where the block's edges line up with another block's.
  drawGuides(L, r) {
    const op = this.op;
    const sx = this.win.scrollX;
    const sy = this.win.scrollY;
    const out = new Map();
    const add = (key, css) => { if (!out.has(key)) out.set(key, css); };
    for (const { b, el } of op.others) {
      const o = b.layout[op.bp];
      const or = el.getBoundingClientRect();
      const top = Math.min(r.top, or.top) + sy;
      const bottom = Math.max(r.bottom, or.bottom) + sy;
      const left = Math.min(r.left, or.left) + sx;
      const right = Math.max(r.right, or.right) + sx;
      if (o.col[0] === L.col[0]) add(`x${L.col[0]}`, { left: `${r.left + sx - 1}px`, top: `${top}px`, width: '2px', height: `${bottom - top}px` });
      if (o.col[1] === L.col[1]) add(`X${L.col[1]}`, { left: `${r.right + sx - 1}px`, top: `${top}px`, width: '2px', height: `${bottom - top}px` });
      if (o.row[0] === L.row[0]) add(`y${L.row[0]}`, { left: `${left}px`, top: `${r.top + sy - 1}px`, width: `${right - left}px`, height: '2px' });
      if (o.row[1] === L.row[1]) add(`Y${L.row[1]}`, { left: `${left}px`, top: `${r.bottom + sy - 1}px`, width: `${right - left}px`, height: '2px' });
    }
    this.guides.replaceChildren(...[...out.values()].map((css) => {
      const d = this.doc.createElement('div');
      d.className = 'ed-guide';
      Object.assign(d.style, css);
      return d;
    }));
  }

  drawSize(L, r) {
    const n = this.sizeEl;
    const cols = L.col[1] - L.col[0];
    const rows = L.row[1] - L.row[0];
    n.textContent = `${cols} ${cols === 1 ? 'column' : 'columns'} by ${rows} ${rows === 1 ? 'row' : 'rows'}`;
    n.hidden = false;
    Object.assign(n.style, { left: `${r.left + this.win.scrollX}px`, top: `${r.bottom + this.win.scrollY + 8}px` });
  }

  // ---------- keys ----------

  // Arrow keys move the selected block one column or row; Delete removes it.
  key(e) {
    const E = this.E;
    const sel = E.S.sel;
    if (E.S.editing || !sel || sel.kind !== 'block' || !E.canLayout() || e.metaKey || e.ctrlKey || e.altKey || !this.win) return false;
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (d) { e.preventDefault(); E.nudge(d[0], d[1], this.bp()); return true; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); E.removeBlock(sel); return true; }
    return false;
  }
}
