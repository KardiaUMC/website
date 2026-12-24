// The formatting bar that floats above text while it is being edited.

import { h, dialog, toast } from './dom.js';
import { linkFields } from './links.js';
import { STYLES, applyStyle, applyAlign, blocksInSelection, styleOf, alignOf, saveRange, restoreRange } from './text.js';

const ICON = {
  bold: '<svg viewBox="0 0 24 24"><path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zm0 7h7a3.5 3.5 0 0 1 0 7H7z" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/></svg>',
  italic: '<svg viewBox="0 0 24 24"><path d="M10 5h8M6 19h8M14 5l-4 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  link: '<svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  ul: '<svg viewBox="0 0 24 24"><path d="M9 6h11M9 12h11M9 18h11" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="4.5" cy="6" r="1.5" fill="currentColor"/><circle cx="4.5" cy="12" r="1.5" fill="currentColor"/><circle cx="4.5" cy="18" r="1.5" fill="currentColor"/></svg>',
  ol: '<svg viewBox="0 0 24 24"><path d="M10 6h10M10 12h10M10 18h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><text x="2" y="8.5" font-size="7" font-family="system-ui" fill="currentColor">1</text><text x="2" y="14.5" font-size="7" font-family="system-ui" fill="currentColor">2</text><text x="2" y="20.5" font-size="7" font-family="system-ui" fill="currentColor">3</text></svg>',
  left: '<svg viewBox="0 0 24 24"><path d="M4 6h16M4 10h10M4 14h16M4 18h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  center: '<svg viewBox="0 0 24 24"><path d="M4 6h16M7 10h10M4 14h16M7 18h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  right: '<svg viewBox="0 0 24 24"><path d="M4 6h16M10 10h10M4 14h16M10 18h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  clear: '<svg viewBox="0 0 24 24"><path d="M6 5h12M12 5l-3 14M4 20l16-16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
};

const unbase = (href) => String(href || '').replace(/^\/preview-media(\/|$)/, '/');

export const createToolbar = (E) => {
  const tool = (key, label, fn) => {
    const b = h('button', { type: 'button', class: 'tb-btn', title: label, 'aria-label': label, 'data-k': key, html: ICON[key] });
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', fn);
    return b;
  };

  const styleBtn = h('button', { type: 'button', class: 'tb-style', 'aria-haspopup': 'true', 'aria-expanded': 'false' }, 'Normal text');
  const styleMenu = h('div', { class: 'tb-menu', role: 'menu', hidden: true },
    STYLES.map((st) => {
      const b = h('button', { type: 'button', role: 'menuitem', class: `tb-menu-item tb-menu-item--${st.key}`, 'data-style': st.key }, st.label);
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => { closeMenu(); run(() => applyStyle(E.frames.win, cur().el, st.key)); });
      return b;
    }));
  const closeMenu = () => { styleMenu.hidden = true; styleBtn.setAttribute('aria-expanded', 'false'); };
  styleBtn.addEventListener('mousedown', (e) => e.preventDefault());
  styleBtn.addEventListener('click', () => {
    styleMenu.hidden = !styleMenu.hidden;
    styleBtn.setAttribute('aria-expanded', String(!styleMenu.hidden));
    // Opens upward when there is no room below the bar.
    styleMenu.classList.remove('is-up');
    if (!styleMenu.hidden && styleMenu.getBoundingClientRect().bottom > window.innerHeight - 8) styleMenu.classList.add('is-up');
  });

  const cur = () => E.S.editing;
  const doc = () => E.frames.doc;
  // Runs a formatting step, then saves the result into the draft.
  // A formatting step is its own step for Undo, apart from the typing around it.
  const run = (fn) => {
    if (!cur()) return;
    E.syncEdit();
    E.breakUndo();
    fn();
    E.syncEdit();
    E.breakUndo();
    update();
  };
  const exec = (cmd) => () => run(() => doc().execCommand(cmd, false, null));

  const done = h('button', { type: 'button', class: 'tb-done' }, 'Done');
  done.addEventListener('mousedown', (e) => e.preventDefault());
  done.addEventListener('click', () => E.commitEdit());

  const rich = h('div', { class: 'tb-rich' },
    h('div', { class: 'tb-group tb-style-wrap' }, styleBtn, styleMenu),
    h('div', { class: 'tb-group' }, tool('bold', 'Bold', exec('bold')), tool('italic', 'Italic', exec('italic')), tool('link', 'Link', () => link())),
    h('div', { class: 'tb-group' }, tool('ul', 'Bulleted list', exec('insertUnorderedList')), tool('ol', 'Numbered list', exec('insertOrderedList'))),
    h('div', { class: 'tb-group' }, ['left', 'center', 'right'].map((a) => tool(a, `Align ${a}`, () => run(() => applyAlign(E.frames.win, cur().el, a))))),
    h('div', { class: 'tb-group' }, tool('clear', 'Clear formatting', exec('removeFormat'))));
  const el = h('div', { class: 'tb', role: 'toolbar', 'aria-label': 'Text formatting', hidden: true }, rich, done);
  document.body.append(el);

  const update = () => {
    const ed = cur();
    if (!ed || ed.kind !== 'rich') return;
    const win = E.frames.win;
    const blocks = blocksInSelection(win, ed.el);
    const st = STYLES.find((x) => x.key === styleOf(blocks[0]));
    styleBtn.textContent = st ? st.label : 'Text style';
    for (const b of styleMenu.children) b.classList.toggle('is-on', !!st && b.dataset.style === st.key);
    const d = doc();
    const on = (k, v) => { const b = el.querySelector(`[data-k="${k}"]`); if (b) b.classList.toggle('is-on', !!v); };
    on('bold', d.queryCommandState('bold'));
    on('italic', d.queryCommandState('italic'));
    on('ul', d.queryCommandState('insertUnorderedList'));
    on('ol', d.queryCommandState('insertOrderedList'));
    const al = alignOf(blocks[0]);
    for (const a of ['left', 'center', 'right']) on(a, al === a);
    const sel = win.getSelection();
    const anchor = sel && sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
    on('link', anchor && anchor.closest('a') && ed.el.contains(anchor.closest('a')));
  };

  const place = () => {
    const ed = cur();
    if (!ed || el.hidden) return;
    const f = E.frames.el.getBoundingClientRect();
    const r = ed.el.getBoundingClientRect();
    // The preview may be drawn smaller than life (see fitStage in editor.js).
    const k = f.width / (E.frames.el.offsetWidth || f.width);
    const tw = el.offsetWidth;
    const th = el.offsetHeight;
    // Above the text (and above the block's Move tab), or below it when there is no room;
    // always inside the preview.
    const tab = E.frames.layout.tabTop();
    let top = f.top + Math.min(r.top, tab ?? r.top) * k - th - 10;
    if (top < f.top + 6) top = f.top + r.bottom * k + 10;
    top = Math.min(Math.max(top, f.top + 6), f.bottom - th - 6);
    const left = Math.max(f.left + 6, Math.min(f.left + r.left * k, f.right - tw - 6));
    el.style.top = `${Math.round(top)}px`;
    el.style.left = `${Math.round(left)}px`;
  };

  let selWatch = null;
  const show = (ed) => {
    rich.hidden = ed.kind !== 'rich';
    el.hidden = false;
    closeMenu();
    place();
    if (selWatch) selWatch.abort();
    selWatch = new AbortController();
    doc().addEventListener('selectionchange', update, { signal: selWatch.signal });
    update();
  };
  const hide = () => {
    el.hidden = true;
    closeMenu();
    if (selWatch) { selWatch.abort(); selWatch = null; }
  };

  const link = async () => {
    const ed = cur();
    if (!ed || ed.kind !== 'rich') return;
    const win = E.frames.win;
    const d = doc();
    const s = win.getSelection();
    const node = s && s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement);
    const anchor = node && node.closest('a') && ed.el.contains(node.closest('a')) ? node.closest('a') : null;
    if (!anchor && (!s || s.isCollapsed)) { toast('Select the words you want to link, then press Link.'); return; }
    const saved = saveRange(win);
    ed.holding = true;
    const lf = linkFields({ href: anchor ? unbase(anchor.getAttribute('href')) : '', newWindow: anchor && anchor.target === '_blank', pages: E.pageOptions(), idPrefix: 'tl' });
    let answer;
    for (;;) {
      answer = await dialog({
        title: anchor ? 'Change this link' : 'Add a link',
        body: lf.el,
        buttons: [
          { label: 'Cancel', value: null },
          anchor ? { label: 'Remove link', value: 'remove', danger: true } : null,
          { label: 'Save link', value: 'save', primary: true },
        ].filter(Boolean),
      });
      if (answer !== 'save' || !lf.value().error) break;
      toast(lf.value().error, { kind: 'error' });
    }
    ed.holding = false;
    if (cur() !== ed) return;
    ed.el.focus();
    restoreRange(win, saved);
    if (answer === 'remove' && anchor) {
      const r = d.createRange();
      r.selectNodeContents(anchor);
      s.removeAllRanges();
      s.addRange(r);
      run(() => d.execCommand('unlink', false, null));
    } else if (answer === 'save') {
      const v = lf.value();
      const setTarget = (a) => { if (v.newWindow) { a.target = '_blank'; a.rel = 'noopener'; } else { a.removeAttribute('target'); a.removeAttribute('rel'); } };
      run(() => {
        if (anchor) { anchor.setAttribute('href', v.href); setTarget(anchor); return; }
        d.execCommand('createLink', false, v.href);
        const r = win.getSelection().rangeCount ? win.getSelection().getRangeAt(0) : null;
        for (const a of ed.el.querySelectorAll('a')) if (a.getAttribute('href') === v.href && (!r || r.intersectsNode(a))) setTarget(a);
      });
    }
  };

  window.addEventListener('resize', place);
  document.addEventListener('pointerdown', (e) => { if (!styleMenu.hidden && !styleMenu.contains(e.target) && e.target !== styleBtn) closeMenu(); });
  return { show, hide, place, update, link, el };
};
