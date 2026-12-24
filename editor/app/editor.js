// The editing screen: page list, preview, settings panel, and everything that keeps a draft safe
// (autosave, one editor per page, publishing, history, undo).

import { h, clear, toast, dialog, dateTime } from './dom.js';
import { api } from './api.js';
import { Frames, frameHead } from './frame.js';
import { createToolbar } from './toolbar.js';
import { renderPanel } from './panels.js';
import { pageHtml, blockHtml } from './render-frame.js';
import { preparePhoto, uploadPhoto } from './photos.js';
import { openPeople } from './people.js';

const SAVE_DELAY = 1200;
const LOCK_BEAT = 30_000;
const IN_PLACE = new Set(['text', 'image', 'button']);

const prettify = (slug) => slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const pathOfSlug = (slug) => (slug === 'home' ? '/' : `/${slug}`);

// Every photo address a page uses.
const mediaOf = (page) => {
  const out = new Set();
  const walk = (n) => {
    if (Array.isArray(n)) n.forEach(walk);
    else if (n && typeof n === 'object') {
      if (typeof n.src === 'string' && n.src.startsWith('/media/')) out.add(n.src);
      Object.values(n).forEach(walk);
    }
  };
  walk(page.sections);
  return out;
};

// Every photo on a page with where it sits in the page's data.
const photosOf = (page) => {
  const out = [];
  const walk = (n, path) => {
    if (Array.isArray(n)) n.forEach((x, i) => walk(x, [...path, i]));
    else if (n && typeof n === 'object') {
      if (typeof n.src === 'string' && /^\/media\/(?!video\/)/.test(n.src)) out.push({ path, image: n });
      for (const [k, v] of Object.entries(n)) if (k !== '_settings' && v && typeof v === 'object') walk(v, [...path, k]);
    }
  };
  walk(page.sections, ['sections']);
  return out;
};

export const startEditor = (root, { me, config, site, onSignedOut }) => {
  const S = {
    me, config, site,
    pages: [],
    slug: null, page: null, published: null, sha: null, baseSha: null, publishedMedia: new Set(),
    hasDraft: false, staleDraft: false,
    readOnly: false, lockedBy: null, lockLost: false, lockError: null,
    undo: [], redo: [], lastKey: null, lastAt: 0,
    dirty: false, saving: null, saveAgain: false, saveTimer: null, saveState: 'clean', saveError: null,
    sel: null, editing: null, viewing: null, device: 'desktop', publishing: false,
  };
  const E = { S };

  // ---------- the screen ----------

  const btn = (label, onclick, cls = 'btn', extra = {}) => h('button', { type: 'button', class: cls, onclick, ...extra }, label);
  const ui = {};
  ui.pagesBtn = btn('Pages', () => root.classList.toggle('show-pages'), 'btn btn--quiet pages-toggle', { 'aria-controls': 'side-l' });
  ui.title = h('span', { class: 'top-title' });
  ui.save = h('span', { class: 'save', role: 'status', 'aria-live': 'polite' });
  ui.desk = btn('Desktop', () => setDevice('desktop'), 'seg-btn', { 'aria-pressed': 'true' });
  ui.phone = btn('Phone', () => setDevice('phone'), 'seg-btn', { 'aria-pressed': 'false' });
  ui.undo = btn('Undo', () => undo(), 'btn btn--quiet', { title: 'Undo (Ctrl or Cmd + Z)' });
  ui.redo = btn('Redo', () => redo(), 'btn btn--quiet', { title: 'Redo (Ctrl or Cmd + Shift + Z)' });
  ui.build = h('a', { class: 'chip', hidden: true, target: '_blank', rel: 'noopener' });
  ui.history = btn('History', () => openHistory(), 'btn btn--quiet');
  ui.preview = btn('Preview', () => preview(), 'btn');
  ui.publish = btn('Publish', () => publish(), 'btn btn--primary');
  ui.people = me.role === 'admin' ? btn('People', () => openPeople(E), 'btn btn--quiet') : null;
  ui.user = h('details', { class: 'user' },
    h('summary', { title: me.email }, me.shownName),
    h('div', { class: 'user-menu' }, h('p', { class: 'hint' }, me.email), btn('Sign out', () => signOut(), 'btn btn--quiet')));
  ui.list = h('ul', { class: 'page-list' });
  ui.banner = h('div', { class: 'banner', hidden: true, role: 'status' });
  ui.frames = h('div', { class: 'frames' });
  ui.stage = h('div', { class: 'stage' }, ui.frames, h('div', { class: 'stage-msg', hidden: true }));
  ui.panel = h('div', { class: 'panel' });

  clear(root).append(h('div', { class: 'app' },
    h('header', { class: 'top' },
      ui.pagesBtn,
      h('div', { class: 'brand' }, 'Kardia', h('span', {}, ' editor')),
      h('div', { class: 'top-page' }, ui.title, ui.save),
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Screen size' }, ui.desk, ui.phone),
      h('div', { class: 'grp' }, ui.undo, ui.redo),
      h('div', { class: 'spacer' }),
      ui.build, ui.history, ui.preview, ui.publish, ui.people, ui.user),
    h('div', { class: 'body' },
      h('aside', { class: 'side-l', id: 'side-l' }, h('h2', { class: 'side-h' }, 'Pages'), ui.list),
      h('main', { class: 'stage-wrap' }, ui.banner, ui.stage),
      h('aside', { class: 'side-r' }, ui.panel))));
  E.ui = ui;

  const frames = new Frames(E, ui.frames);
  E.frames = frames;
  const toolbar = createToolbar(E);
  E.toolbar = toolbar;

  // ---------- data helpers ----------

  const at = (path, page = S.page) => path.reduce((o, k) => (o == null ? o : o[k]), page);
  const setIn = (page, path, v) => { at(path.slice(0, -1), page)[path.at(-1)] = v; };
  const blockIndex = (s, id, page = S.page) => ((page.sections[s] && page.sections[s].blocks) || []).findIndex((b) => b.id === id);
  const pathFor = (sel) => {
    if (!sel) return null;
    if (sel.kind === 'section') return ['sections', sel.s];
    if (sel.kind === 'block') return ['sections', sel.s, 'blocks', blockIndex(sel.s, sel.id)];
    if (sel.kind === 'item') return ['sections', sel.s, 'list', 'items', sel.n];
    if (sel.kind === 'gimg') return [...galleryPath(sel), sel.n];
    return null;
  };
  const galleryPath = (sel) => (sel.id ? ['sections', sel.s, 'blocks', blockIndex(sel.s, sel.id), 'images'] : ['sections', sel.s, 'gallery', 'images']);
  const photoPathFor = (sel) => {
    if (!sel || sel.kind === 'site') return null;
    const base = pathFor(sel);
    const o = base && at(base);
    if (!o) return null;
    if (sel.kind === 'block') return o.type === 'image' && o.image ? [...base, 'image'] : null;
    if (sel.kind === 'gimg') return o.src ? base : null;
    if (sel.kind === 'item') return o.image && o.image.src ? [...base, 'image'] : null;
    if (sel.kind === 'section') return o.background && o.background.image && !o.background.video ? [...base, 'background', 'image'] : null;
    return null;
  };
  // The selection that owns a spot in the data (used to point at a problem).
  const selFromPath = (path) => {
    const [, s, a, b, c] = path;
    if (a === 'blocks') {
      const block = S.page.sections[s].blocks[b];
      return c === 'images' ? { kind: 'gimg', s, id: block.id, n: path[5] } : { kind: 'block', s, id: block.id };
    }
    if (a === 'list') return { kind: 'item', s, n: c };
    if (a === 'gallery') return { kind: 'gimg', s, id: null, n: path[4] };
    return { kind: 'section', s };
  };
  const refreshFor = (sel) => {
    if (sel && sel.kind === 'block') {
      const b = at(pathFor(sel));
      if (b && IN_PLACE.has(b.type)) return { block: { s: sel.s, id: sel.id } };
    }
    return 'frame';
  };
  const pageOptions = () => S.pages.map((p) => ({ path: p.path, title: p.title }));
  const canEdit = () => !!S.page && !S.readOnly && !S.viewing && !S.publishing;
  const isNewPhoto = (src) => !S.publishedMedia.has(src);

  Object.assign(E, { at, pathFor, galleryPath, photoPathFor, refreshFor, pageOptions, canEdit, canEditPage: () => !S.readOnly, isNewPhoto, renderPanel: () => renderPanel(E) });

  // ---------- drawing ----------

  const renderFrame = ({ keepScroll = true } = {}) => {
    const page = S.viewing ? S.viewing.page : S.page;
    if (!page) return Promise.resolve();
    return frames.show(pageHtml(S.site, page, { editor: true, head: frameHead() }), { keepScroll });
  };

  const renderList = () => {
    clear(ui.list).append(...S.pages.map((p) => h('li', {},
      h('a', { href: `#/${p.slug}`, class: `pl-link${p.slug === S.slug ? ' is-current' : ''}`, 'aria-current': p.slug === S.slug ? 'page' : null, onclick: () => root.classList.remove('show-pages') },
        h('span', { class: 'pl-title' }, p.title),
        p.editing ? h('span', { class: 'tag tag--lock' }, `${p.editing} is editing`) : p.draft ? h('span', { class: 'tag tag--draft' }, 'Draft') : null))));
  };

  const loadPages = async () => {
    const titles = new Map();
    const walk = (items) => (items || []).forEach((x) => { if (x.href && !titles.has(x.href)) titles.set(x.href, x.title); walk(x.items); });
    walk(S.site.header && S.site.header.menu);
    const order = [...titles.keys()];
    const { pages } = await api('GET', '/api/pages');
    S.pages = pages.map((p) => {
      const path = pathOfSlug(p.slug);
      return { ...p, path, title: p.slug === 'home' ? 'Home' : titles.get(path) || prettify(p.slug) };
    }).sort((a, b) => {
      const ia = order.indexOf(a.path); const ib = order.indexOf(b.path);
      return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || a.title.localeCompare(b.title);
    });
    renderList();
  };

  const setSave = (state, msg) => {
    S.saveState = state;
    const text = {
      clean: S.hasDraft ? 'Draft saved' : 'Published version',
      unsaved: 'Unsaved changes',
      saving: 'Saving…',
      saved: 'Draft saved',
      error: `Not saved: ${msg || 'try again'}`,
    }[state];
    ui.save.textContent = text;
    ui.save.className = `save save--${state}`;
  };

  const updateButtons = () => {
    const editing = canEdit();
    ui.undo.disabled = !editing || (!S.undo.length && !S.editing);
    ui.redo.disabled = !editing || (!S.redo.length && !S.editing);
    ui.publish.disabled = !editing || (!S.hasDraft && !S.dirty);
    ui.publish.title = ui.publish.disabled && editing ? 'There are no changes to publish yet' : '';
    ui.history.disabled = !S.page;
    ui.preview.disabled = !S.page;
    ui.title.textContent = S.page ? S.page.title : '';
  };

  const updateBanner = () => {
    const b = clear(ui.banner);
    let parts = null;
    if (S.viewing) {
      parts = [h('span', {}, `You are looking at the version from ${dateTime(S.viewing.date)}.`),
        S.readOnly ? null : btn('Restore this version', () => restoreViewing(), 'btn btn--sm btn--primary'),
        btn('Back to the current page', () => stopViewing(), 'btn btn--sm')];
    } else if (S.readOnly && S.lockedBy) {
      parts = [h('span', {}, S.lockLost
        ? `${S.lockedBy} took over this page. Your changes up to then are saved in the draft.`
        : `${S.lockedBy} is editing this page right now. You can look, and editing opens when they finish.`),
        me.role === 'admin' ? btn('Take over', () => takeOver(), 'btn btn--sm') : null];
    } else if (S.readOnly && S.lockError) {
      parts = [h('span', {}, `This page could not be opened for editing. ${S.lockError}`), btn('Try again', () => openPage(S.slug), 'btn btn--sm')];
    }
    b.hidden = !parts;
    b.className = `banner${S.viewing ? ' banner--view' : ' banner--warn'}`;
    if (parts) b.append(...parts.filter(Boolean));
  };

  const renderAll = async (opts) => {
    updateButtons();
    updateBanner();
    renderPanel(E);
    renderList();
    await renderFrame(opts);
  };

  // Desktop view always draws the site's desktop layout: on a narrow window the page is drawn
  // 1100 pixels wide and shrunk to fit, instead of switching to the phone layout.
  const DESIGN_WIDTH = 1100;
  const fitStage = () => {
    const fr = ui.frames;
    const w = ui.stage.clientWidth;
    if (S.device === 'phone' || w >= 1000 || !w) { fr.removeAttribute('style'); }
    else {
      const k = w / DESIGN_WIDTH;
      fr.style.cssText = `right:auto;bottom:auto;width:${DESIGN_WIDTH}px;height:${ui.stage.clientHeight / k}px;transform:scale(${k});transform-origin:0 0`;
    }
    toolbar.place();
  };
  new ResizeObserver(fitStage).observe(ui.stage);

  const setDevice = (d) => {
    S.device = d;
    ui.stage.classList.toggle('is-phone', d === 'phone');
    ui.desk.setAttribute('aria-pressed', String(d === 'desktop'));
    ui.phone.setAttribute('aria-pressed', String(d === 'phone'));
    fitStage();
    setTimeout(() => toolbar.place(), 50);
  };

  // ---------- selecting and changing ----------

  const select = (sel, { keepEditing = false } = {}) => {
    if (!keepEditing && S.editing) commitEdit();
    S.sel = sel || null;
    frames.drawSelection();
    renderPanel(E);
    if (sel && window.matchMedia('(max-width: 899px)').matches) root.classList.add('show-panel');
  };

  const markDirty = () => {
    S.dirty = true;
    setSave('unsaved');
    clearTimeout(S.saveTimer);
    S.saveTimer = setTimeout(save, SAVE_DELAY);
  };

  const applyRefresh = (refresh) => {
    if (refresh === 'frame') renderFrame();
    else if (refresh && refresh.block) {
      const b = at(pathFor({ kind: 'block', ...refresh.block }));
      if (!b || !frames.replaceBlock(refresh.block.s, blockHtml(S.site, S.page, b), b.id)) renderFrame();
    }
  };

  // Every change goes through here, so it can be undone and is saved to the draft.
  const change = (fn, { key = null, refresh = 'frame' } = {}) => {
    if (!canEdit()) return false;
    const t = Date.now();
    if (!(key && key === S.lastKey && t - S.lastAt < 2000)) {
      S.undo.push(JSON.stringify(S.page));
      if (S.undo.length > 100) S.undo.shift();
    }
    S.lastKey = key;
    S.lastAt = t;
    S.redo = [];
    fn(S.page);
    markDirty();
    applyRefresh(refresh);
    updateButtons();
    return true;
  };

  const restoreSnapshot = (from, to) => {
    if (!from.length) return;
    to.push(JSON.stringify(S.page));
    S.page = JSON.parse(from.pop());
    S.lastKey = null;
    markDirty();
    renderFrame();
    renderPanel(E);
    updateButtons();
  };
  const undo = () => {
    if (S.editing) { frames.doc.execCommand('undo'); syncEdit(); return; }
    if (canEdit()) restoreSnapshot(S.undo, S.redo);
  };
  const redo = () => {
    if (S.editing) { frames.doc.execCommand('redo'); syncEdit(); return; }
    if (canEdit()) restoreSnapshot(S.redo, S.undo);
  };

  // ---------- editing words ----------

  const syncEdit = () => {
    const ed = S.editing;
    if (!ed) return;
    const v = ed.read();
    if (v === ed.synced) return;
    const path = [...pathFor(ed.owner), ...ed.field];
    if (change((page) => setIn(page, path, v), { key: `edit:${path.join('.')}`, refresh: 'none' })) ed.synced = v;
  };

  const commitEdit = () => {
    const ed = S.editing;
    if (!ed) return;
    if (ed.kind === 'plain' && !ed.read()) {
      ed.el.textContent = ed.start;
      toast('A title cannot be blank, so the old title was put back.');
    }
    syncEdit();
    S.editing = null;
    frames.stopEdit(ed);
    toolbar.hide();
    if (ed.synced !== ed.start) applyRefresh(ed.owner.kind === 'block' ? { block: { s: ed.owner.s, id: ed.owner.id } } : 'frame');
    updateButtons();
  };

  // The next change starts a new step for Undo.
  const breakUndo = () => { S.lastKey = null; };

  Object.assign(E, { select, change, syncEdit, commitEdit, undo, redo, breakUndo });

  // ---------- saving ----------

  const save = () => {
    clearTimeout(S.saveTimer);
    S.saveTimer = null;
    if (S.saving) { S.saveAgain = true; return S.saving; }
    if (!S.dirty || S.readOnly) return Promise.resolve();
    const slug = S.slug;
    S.dirty = false;
    setSave('saving');
    // api() turns the draft into text straight away, so later changes are not mixed in.
    S.saving = api('PUT', `/api/drafts/${slug}`, { data: S.page, baseSha: S.baseSha }).then(() => {
      if (slug !== S.slug) return;
      const first = !S.hasDraft;
      S.hasDraft = true;
      if (first && !S.sel && !S.viewing) renderPanel(E);
      setSave(S.dirty ? 'unsaved' : 'saved');
      const p = S.pages.find((x) => x.slug === slug);
      if (p && !p.draft) { p.draft = { by: me.shownName, at: Date.now() }; renderList(); }
    }, (e) => {
      if (slug !== S.slug) return;
      S.dirty = true;
      if (e.status === 401) return signedOut();
      if (e.status === 423) return lostLock(e.data.editing);
      setSave('error', e.message);
      S.saveTimer = setTimeout(save, 15_000);
    }).finally(() => {
      S.saving = null;
      updateButtons();
      if (S.saveAgain) { S.saveAgain = false; if (S.dirty && slug === S.slug) save(); }
    });
    return S.saving;
  };

  // Waits until everything is saved. Answers false when the draft could not be saved.
  const flushSave = async () => {
    clearTimeout(S.saveTimer);
    for (let i = 0; i < 5 && (S.saving || S.dirty); i++) {
      if (S.saving) await S.saving;
      else { await save(); if (S.dirty) return false; }
    }
    return !S.dirty;
  };

  // ---------- one editor per page ----------

  const lock = async (takeOverLock = false) => {
    try {
      const r = await api('POST', `/api/locks/${S.slug}`, takeOverLock ? { takeOver: true } : {});
      S.lockError = null;
      if (r.ok) { S.readOnly = false; S.lockedBy = null; S.lockLost = false; } else { S.readOnly = true; S.lockedBy = r.editing; }
    } catch (e) {
      if (e.status === 401) return signedOut();
      S.readOnly = true;
      S.lockedBy = null;
      S.lockError = e.message;
    }
  };

  const lostLock = (who) => {
    if (S.editing) { const ed = S.editing; S.editing = null; frames.stopEdit(ed); toolbar.hide(); }
    // Changes after the take-over cannot be saved; the banner says so.
    clearTimeout(S.saveTimer);
    S.dirty = false;
    S.readOnly = true;
    S.lockedBy = who || 'Someone else';
    S.lockLost = true;
    setSave('clean');
    updateButtons();
    updateBanner();
    renderPanel(E);
    frames.drawSelection();
  };

  const takeOver = async () => {
    const ok = await dialog({
      title: `Take over from ${S.lockedBy}?`,
      body: h('p', {}, `${S.lockedBy} will not be able to keep editing this page. Changes they made are already saved in the draft.`),
      buttons: [{ label: 'Cancel', value: false }, { label: 'Take over', value: true, primary: true }],
    });
    if (!ok) return;
    await lock(true);
    if (!S.readOnly) openPage(S.slug, { reload: true });
  };

  const heartbeat = async () => {
    if (!S.slug || document.hidden && S.readOnly) return;
    const slug = S.slug;
    if (S.readOnly && S.lockedBy && !S.lockLost) {
      // Waiting for someone else: open the page for editing once they are done.
      await lock();
      if (slug === S.slug && !S.readOnly) { toast('The page is free now, so editing is on.'); openPage(slug, { reload: true }); }
      else updateBanner();
      return;
    }
    if (S.readOnly) return;
    try {
      const r = await api('POST', `/api/locks/${slug}`, {});
      if (slug === S.slug && !r.ok) lostLock(r.editing);
    } catch (e) {
      if (e.status === 401) signedOut();
    }
  };
  const beat = setInterval(heartbeat, LOCK_BEAT);

  const releaseLock = (slug) => {
    if (!slug) return;
    fetch(`/api/locks/${slug}`, { method: 'DELETE', credentials: 'same-origin', keepalive: true }).catch(() => {});
  };

  // ---------- opening a page ----------

  let opening = 0;
  const leavePage = async () => {
    if (!S.slug) return true;
    commitEdit();
    const saved = await flushSave();
    if (!S.readOnly) releaseLock(S.slug);
    return saved;
  };

  const openPage = async (slug, { reload = false } = {}) => {
    if (!slug) return;
    const token = ++opening;
    if (!reload && S.slug && S.slug !== slug) {
      const saved = await leavePage();
      if (!saved) {
        const go = await dialog({ title: 'Leave without saving?', body: h('p', {}, 'The last changes on this page could not be saved. If you leave now, they are lost.'), buttons: [{ label: 'Stay', value: false, primary: true }, { label: 'Leave', value: true, danger: true }] });
        if (!go) { history.replaceState(null, '', `#/${S.slug}`); return; }
      }
    }
    if (token !== opening) return;
    S.slug = slug;
    if (location.hash !== `#/${slug}`) history.replaceState(null, '', `#/${slug}`);
    S.editing = null;
    toolbar.hide();
    const msg = ui.stage.querySelector('.stage-msg');
    msg.hidden = false;
    msg.textContent = 'Opening the page…';
    let data;
    try {
      data = await api('GET', `/api/pages/${slug}`);
    } catch (e) {
      if (e.status === 401) return signedOut();
      msg.textContent = e.message;
      return;
    }
    if (token !== opening) return;
    S.published = data.published;
    S.sha = data.sha;
    S.page = data.draft ? data.draft.data : structuredClone(data.published);
    S.baseSha = data.draft ? data.draft.baseSha || data.sha : data.sha;
    S.hasDraft = !!data.draft;
    S.staleDraft = !!(data.draft && data.draft.baseSha && data.draft.baseSha !== data.sha);
    S.publishedMedia = mediaOf(data.published);
    S.undo = [];
    S.redo = [];
    S.lastKey = null;
    S.dirty = false;
    if (!reload) S.sel = null;
    S.viewing = null;
    S.readOnly = false;
    S.lockedBy = null;
    S.lockLost = false;
    await lock();
    if (token !== opening) return;
    setSave('clean');
    document.title = `${S.page.title} | Kardia editor`;
    await renderAll({ keepScroll: reload });
    msg.hidden = true;
  };

  // ---------- photos ----------

  const replacePhoto = async (path, file, statusEl) => {
    if (!canEdit()) return;
    const say = (t) => { if (statusEl) statusEl.textContent = t; };
    const note = toast('Preparing the photo…', { ms: 120_000 });
    try {
      say('Preparing the photo…');
      const photo = await preparePhoto(file);
      const up = await uploadPhoto(photo, (n, total) => { const t = `Uploading ${n} of ${total}…`; say(t); note.firstChild.textContent = t; });
      const owner = selFromPath(path);
      const ok = change((page) => {
        const next = { ...(at(path, page) || {}), src: up.src, width: up.width, height: up.height, alt: '' };
        delete next.focal;
        setIn(page, path, next);
      }, { refresh: refreshFor(owner) });
      say('');
      if (ok) {
        renderPanel(E);
        toast('Photo replaced. Please add a short description of it.');
      }
    } catch (e) {
      say('');
      if (e.status === 401) return signedOut();
      toast(e.message, { kind: 'error', ms: 8000 });
    } finally {
      note.remove();
    }
  };
  E.replacePhoto = replacePhoto;

  // ---------- publishing ----------

  const draftProblems = () => photosOf(S.page)
    .filter((p) => isNewPhoto(p.image.src) && !String(p.image.alt || '').trim())
    .map((p) => ({ text: 'A new photo needs a description.', sel: selFromPath(p.path) }));

  const setPublishing = (on) => {
    S.publishing = on;
    ui.publish.textContent = on ? 'Publishing…' : 'Publish';
    updateButtons();
    renderPanel(E);
    frames.drawSelection();
  };

  const publish = async () => {
    commitEdit();
    if (!(await flushSave())) { toast('The draft could not be saved, so it cannot be published yet. Try again in a moment.', { kind: 'error' }); return; }
    if (!S.hasDraft) { toast('There are no changes to publish on this page yet.'); return; }
    const problems = draftProblems();
    if (problems.length) {
      await dialog({
        title: 'Almost ready',
        body: (close) => h('div', {}, h('p', {}, 'Fix these first:'), h('ul', { class: 'problems' }, problems.map((p) => h('li', {}, p.text, ' ', btn('Show me', () => { close(null); select(p.sel); frames.scrollToSelection(); }, 'btn btn--sm btn--quiet'))))),
        buttons: [{ label: 'OK', value: true, primary: true }],
      });
      return;
    }
    const ok = await dialog({
      title: `Publish the ${S.page.title} page?`,
      body: h('p', {}, 'Visitors will see your changes in about a minute. You can bring back the earlier version from History at any time.'),
      buttons: [{ label: 'Cancel', value: false }, { label: 'Publish', value: true, primary: true }],
    });
    if (ok) await sendPublish(false);
  };

  const sendPublish = async (overwrite) => {
    const slug = S.slug;
    setPublishing(true);
    try {
      const r = await api('POST', `/api/publish/${slug}`, overwrite ? { overwrite: true } : {});
      const d = await api('GET', `/api/pages/${slug}`);
      if (slug === S.slug) {
        S.published = d.published;
        S.sha = d.sha;
        S.baseSha = d.sha;
        S.page = d.draft ? d.draft.data : structuredClone(d.published);
        S.hasDraft = !!d.draft;
        S.staleDraft = false;
        S.publishedMedia = mediaOf(d.published);
        setSave('clean');
        renderPanel(E);
        renderFrame();
      }
      const p = S.pages.find((x) => x.slug === slug);
      if (p) { p.draft = null; renderList(); }
      watchBuild(r.sha, slug);
    } catch (e) {
      if (e.status === 401) return signedOut();
      if (e.status === 423) return lostLock(e.data.editing);
      if (e.status === 409 && e.data.conflict) {
        setPublishing(false);
        const again = await dialog({
          title: 'Someone else published this page',
          body: h('p', {}, 'Someone published this page after your changes began. Publishing now replaces their version with yours. Open History first if you want to see their version.'),
          buttons: [{ label: 'Cancel', value: false }, { label: 'Publish mine anyway', value: true, danger: true }],
        });
        if (again) return sendPublish(true);
        return;
      }
      if (e.data && e.data.problems) {
        await dialog({ title: 'This page cannot be published yet', body: h('div', {}, h('p', {}, e.message), h('ul', { class: 'problems' }, e.data.problems.map((x) => h('li', {}, String(x))))), buttons: [{ label: 'OK', value: true, primary: true }] });
      } else toast(e.message, { kind: 'error', ms: 9000 });
    } finally {
      setPublishing(false);
    }
  };

  // The site rebuilds on GitHub after each publish; this follows it until the page is live.
  const watchBuild = (sha, slug) => {
    const chip = ui.build;
    const path = pathOfSlug(slug);
    const p = S.pages.find((x) => x.slug === slug);
    const name = p ? p.title : 'Page';
    const liveUrl = `${S.config.siteUrl.replace(/\/$/, '')}${path === '/' ? '/' : path}`;
    chip.hidden = false;
    chip.className = 'chip chip--busy';
    chip.textContent = `Publishing ${name}…`;
    chip.removeAttribute('href');
    chip.removeAttribute('title');
    const t0 = Date.now();
    const poll = async () => {
      let b = null;
      try { b = await api('GET', `/api/builds/${sha}`); } catch { /* try again */ }
      if (b && b.status === 'completed') {
        if (b.conclusion === 'success') {
          chip.className = 'chip chip--ok';
          chip.textContent = `${name} is live`;
          chip.href = liveUrl;
          chip.title = 'Open the live page';
          toast('Published. The page is live.', { action: { href: liveUrl, label: 'Open it' } });
        } else {
          chip.className = 'chip chip--bad';
          chip.textContent = `${name} not published`;
          if (b.url) chip.href = b.url;
          toast('GitHub could not rebuild the site, so the last version stays live. Ask a site admin to check.', { kind: 'error', ms: 12_000 });
        }
        setTimeout(() => { if (chip.textContent === `${name} is live`) chip.hidden = true; }, 60_000);
        return;
      }
      if (Date.now() - t0 > 10 * 60_000) { chip.hidden = true; toast('Still publishing. Check the site again in a few minutes.'); return; }
      setTimeout(poll, 4000);
    };
    setTimeout(poll, 3000);
  };

  // ---------- drafts, preview, history ----------

  const discardDraft = async () => {
    const ok = await dialog({
      title: 'Discard the draft?',
      body: h('p', {}, 'This throws away every unpublished change on this page, including changes other editors made. The published page stays as it is.'),
      buttons: [{ label: 'Cancel', value: false }, { label: 'Discard the draft', value: true, danger: true }],
    });
    if (!ok) return;
    commitEdit();
    clearTimeout(S.saveTimer);
    if (S.saving) await S.saving;
    S.dirty = false;
    try {
      await api('DELETE', `/api/drafts/${S.slug}`);
    } catch (e) {
      if (e.status === 401) return signedOut();
      toast(e.message, { kind: 'error' });
      return;
    }
    const p = S.pages.find((x) => x.slug === S.slug);
    if (p) p.draft = null;
    await openPage(S.slug, { reload: true });
    toast('The draft was discarded.');
  };
  E.discardDraft = discardDraft;

  const preview = async () => {
    commitEdit();
    const w = window.open('about:blank', 'kardia-preview');
    await flushSave();
    const url = `/preview.html?t=${Date.now()}#${S.slug}`;
    if (w) w.location.href = url;
    else location.href = url;
  };

  const openHistory = async () => {
    commitEdit();
    const slug = S.slug;
    const box = h('div', { class: 'hist' }, h('p', { class: 'note' }, 'Loading…'));
    let closeIt = null;
    const done = dialog({ title: `History of the ${S.page.title} page`, body: (close) => { closeIt = close; return box; }, buttons: [{ label: 'Close', value: null }], wide: true });
    try {
      const { versions } = await api('GET', `/api/history/${slug}`);
      clear(box);
      if (!versions.length) box.append(h('p', { class: 'note' }, 'No earlier versions yet.'));
      box.append(h('p', { class: 'hint' }, 'Each time the page is published, the version is kept here. Show one to look at it; restoring it makes it your draft, so you can check it before publishing.'),
        h('ol', { class: 'hist-list' }, versions.map((v, i) => h('li', {},
          h('div', {}, h('strong', {}, dateTime(v.date)), i === 0 ? h('span', { class: 'tag tag--live' }, 'Live now') : null, h('div', { class: 'hint' }, v.message)),
          btn('Show', async () => { closeIt(null); await showVersion(slug, v); }, 'btn btn--sm')))));
    } catch (e) {
      clear(box).append(h('p', { class: 'fld-err' }, e.message));
    }
    await done;
  };

  const showVersion = async (slug, v) => {
    try {
      const { page } = await api('GET', `/api/history/${slug}/${v.sha}`);
      if (slug !== S.slug) return;
      S.viewing = { sha: v.sha, date: v.date, message: v.message, page };
      S.sel = null;
      await renderAll({ keepScroll: false });
    } catch (e) { toast(e.message, { kind: 'error' }); }
  };

  const stopViewing = async () => {
    S.viewing = null;
    await renderAll({ keepScroll: false });
  };

  const restoreViewing = async () => {
    const v = S.viewing;
    const ok = await dialog({
      title: 'Restore this version?',
      body: h('p', {}, `The version from ${dateTime(v.date)} becomes your draft. Look it over, then press Publish to make it live again.`),
      buttons: [{ label: 'Cancel', value: false }, { label: 'Restore', value: true, primary: true }],
    });
    if (!ok) return;
    S.viewing = null;
    const old = structuredClone(v.page);
    const { slug, path } = S.page;
    change((page) => {
      for (const k of Object.keys(page)) delete page[k];
      Object.assign(page, old, { slug, path });
    }, { refresh: 'none' });
    await renderAll({ keepScroll: false });
    toast('Restored. Press Publish when it looks right.');
  };
  Object.assign(E, { restoreViewing, stopViewing });

  // ---------- signing out ----------

  let ended = false;
  const stop = () => { ended = true; clearInterval(beat); clearTimeout(S.saveTimer); toolbar.el.remove(); };
  const signedOut = () => {
    if (ended) return;
    stop();
    onSignedOut('Your sign-in has ended. Please sign in again. Your saved draft is kept.');
  };
  const signOut = async () => {
    await leavePage();
    stop();
    await api('POST', '/api/sign-out', {}).catch(() => {});
    onSignedOut('You are signed out.');
  };

  // ---------- page-wide keys and safety nets ----------

  window.addEventListener('keydown', (e) => {
    if (ended) return;
    const t = e.target;
    if (t && (t.closest('input, textarea, select, [contenteditable], dialog'))) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
    else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    else if (e.key === 'Escape' && S.sel) select(null);
  });
  // A photo dropped beside the drop spots must not replace the editor with the photo.
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());
  window.addEventListener('beforeunload', (e) => {
    if (ended) return;
    if (S.editing) syncEdit();
    if (S.dirty || S.saving) { save(); e.preventDefault(); e.returnValue = ''; }
  });
  window.addEventListener('pagehide', () => { if (!ended && !S.readOnly) releaseLock(S.slug); });
  window.addEventListener('hashchange', () => {
    const slug = location.hash.replace(/^#\/?/, '');
    if (slug && slug !== S.slug) openPage(slug);
  });
  document.addEventListener('click', (e) => {
    if (!ui.user.contains(e.target)) ui.user.open = false;
  });

  // ---------- start ----------

  // On a phone the editor starts in Phone view.
  setDevice(window.matchMedia('(max-width: 899px)').matches ? 'phone' : 'desktop');
  (async () => {
    try {
      await loadPages();
    } catch (e) {
      if (e.status === 401) return signedOut();
      toast(e.message, { kind: 'error' });
    }
    const want = location.hash.replace(/^#\/?/, '');
    const first = S.pages.find((p) => p.slug === want) || S.pages.find((p) => p.slug === 'home') || S.pages[0];
    if (first) openPage(first.slug);
  })();
  return E;
};
