// The settings panel on the right: what can be changed about whatever is selected on the page.

import { h, clear, dateTime } from './dom.js';
import { linkFields } from './links.js';

const BLOCK_NAMES = { text: 'Text', image: 'Photo', button: 'Button', form: 'Form', marquee: 'Scrolling text', instagram: 'Instagram', social: 'Social links', gallery: 'Photo slideshow' };

const note = (...t) => h('p', { class: 'note' }, ...t);
const later = (what) => note(`${what} arrive in a later version of the editor.`);

// A preview address for a photo, small copy when there is one.
export const thumbSrc = (src, big = false) => {
  if (!src) return '';
  const name = src.replace(/^\/media\//, '');
  return `/preview-media/media/${big || /\//.test(name) ? '' : 'w1000/'}${name}`;
};

const field = (label, input, hint) => {
  const id = `f${Math.random().toString(36).slice(2, 8)}`;
  input.id = id;
  return h('div', { class: 'fld' }, h('label', { class: 'lbl', for: id }, label), input, hint ? h('p', { class: 'hint' }, hint) : null);
};

// ---------- photo ----------

const photoBox = (E, path, { heading = 'Photo', fit } = {}) => {
  const im = E.at(path);
  if (!im || !im.src) return note('This spot has no photo.');
  const isNew = E.isNewPhoto(im.src);
  const status = h('p', { class: 'up-status', role: 'status' });
  const file = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/heic,image/heif', hidden: true });
  const replace = h('button', { type: 'button', class: 'btn btn--primary', disabled: !E.canEdit() }, 'Replace photo');
  replace.addEventListener('click', () => file.click());
  file.addEventListener('change', () => { if (file.files[0]) E.replacePhoto(path, file.files[0], status); file.value = ''; });

  // Click the photo to choose the part that stays in view when it is cropped.
  const dot = h('span', { class: 'focal-dot' });
  const pic = h('img', { src: thumbSrc(im.src), alt: '', draggable: 'false' });
  const frame = h('div', { class: `focal${E.canEdit() ? '' : ' is-ro'}`, title: 'Click the part of the photo that should always stay in view' }, pic, dot);
  const showDot = (f) => { dot.style.left = `${(f ? f[0] : 0.5) * 100}%`; dot.style.top = `${(f ? f[1] : 0.5) * 100}%`; };
  showDot(im.focal);
  frame.addEventListener('click', (e) => {
    if (!E.canEdit()) return;
    const r = pic.getBoundingClientRect();
    const f = [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))].map((v) => Math.round(v * 1000) / 1000);
    showDot(f);
    E.change((page) => { E.at(path, page).focal = f; }, { refresh: E.refreshFor(E.S.sel) });
  });

  const drop = h('div', { class: 'drop' }, frame, h('p', { class: 'hint' }, 'Drop a new photo here or onto the page.'));
  drop.addEventListener('dragover', (e) => { if (E.canEdit() && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); drop.classList.add('is-over'); } });
  drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('is-over');
    const f = e.dataTransfer.files[0];
    if (f && E.canEdit()) E.replacePhoto(path, f, status);
  });

  const alt = h('textarea', { class: 'inp', rows: '3', maxlength: '300', disabled: !E.canEdit(), placeholder: 'For example: Children singing at the Christmas service' });
  alt.value = im.alt || '';
  const altWarn = h('p', { class: 'fld-err', role: 'alert' });
  const checkAlt = () => { altWarn.textContent = isNew && !alt.value.trim() ? 'A new photo needs a description before it can be published.' : ''; };
  checkAlt();
  alt.addEventListener('input', () => {
    checkAlt();
    E.change((page) => { E.at(path, page).alt = alt.value.replace(/\s+/g, ' ').trimStart(); }, { key: `alt:${path.join('.')}`, refresh: 'none' });
  });

  return h('div', { class: 'photo' },
    h('h3', { class: 'sub' }, heading),
    drop,
    h('div', { class: 'row' }, replace, file),
    status,
    field(isNew ? 'Description (required)' : 'Description', alt, 'Describe the photo in a few words for people who use screen readers.'),
    altWarn,
    fit === 'cover' || fit === undefined ? h('p', { class: 'hint' }, 'Click the photo above to choose the part that always stays in view.') : null);
};

// ---------- button and link ----------

const buttonFields = (E, path, { labelKey = 'text' } = {}) => {
  const b = E.at(path);
  const label = h('input', { class: 'inp', type: 'text', maxlength: '80', disabled: !E.canEdit() });
  label.value = b[labelKey] || '';
  label.addEventListener('input', () => {
    E.change((page) => { E.at(path, page)[labelKey] = label.value; }, { key: `lbl:${path.join('.')}`, refresh: E.refreshFor(E.S.sel) });
  });
  const lf = linkFields({
    href: b.href,
    newWindow: b.newWindow,
    pages: E.pageOptions(),
    idPrefix: 'bl',
    onChange: (v) => E.change((page) => { const o = E.at(path, page); o.href = v.href; o.newWindow = v.newWindow; }, { key: `href:${path.join('.')}`, refresh: E.refreshFor(E.S.sel) }),
  });
  if (!E.canEdit()) lf.el.querySelectorAll('select, input').forEach((x) => { x.disabled = true; });
  return h('div', {}, field('Button text', label), lf.el);
};

const imageLink = (E, blockPath) => {
  const b = E.at(blockPath);
  const lf = linkFields({
    href: b.link && b.link.href,
    newWindow: b.link && b.link.newWindow,
    pages: E.pageOptions(),
    idPrefix: 'il',
    onChange: (v) => E.change((page) => { E.at(blockPath, page).link = { href: v.href, newWindow: v.newWindow }; }, { key: `ilink:${blockPath.join('.')}`, refresh: E.refreshFor(E.S.sel) }),
  });
  if (!E.canEdit()) lf.el.querySelectorAll('select, input').forEach((x) => { x.disabled = true; });
  const remove = b.link && b.link.href && E.canEdit()
    ? h('button', { type: 'button', class: 'btn btn--quiet', onclick: () => { E.change((page) => { E.at(blockPath, page).link = null; }, { refresh: E.refreshFor(E.S.sel) }); E.renderPanel(); } }, 'Remove the link')
    : null;
  return h('details', { class: 'more', open: !!(b.link && b.link.href) }, h('summary', {}, 'Link this photo to a page'), lf.el, remove);
};

// ---------- panels ----------

const head = (E, title, sub) => h('div', { class: 'pn-head' },
  h('div', {}, h('h2', { class: 'pn-title' }, title), sub ? h('p', { class: 'pn-sub' }, sub) : null),
  h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', title: 'Close', onclick: () => E.select(null) }, '×'));

const pagePanel = (E) => {
  const S = E.S;
  const p = S.page;
  const parts = [h('div', { class: 'pn-head' }, h('div', {}, h('h2', { class: 'pn-title' }, p.title), h('p', { class: 'pn-sub' }, p.path)))];
  if (S.hasDraft || S.dirty) {
    parts.push(h('div', { class: 'callout' },
      h('p', {}, h('strong', {}, 'Draft. '), 'These changes are saved but not published yet. Visitors still see the published page.'),
      E.canEdit() ? h('button', { type: 'button', class: 'btn btn--quiet', onclick: () => E.discardDraft() }, 'Discard the draft') : null));
  } else {
    parts.push(note('This is the published page. Your changes save as a draft automatically, and visitors see nothing until you press Publish.'));
  }
  if (S.staleDraft) {
    parts.push(h('div', { class: 'callout callout--warn' }, h('p', {}, 'Someone published this page after this draft was started. Publishing the draft will replace their version, so check the page first.')));
  }
  parts.push(h('h3', { class: 'sub' }, 'How to edit'),
    h('ul', { class: 'tips' },
      h('li', {}, 'Click any words on the page to change them. A bar appears above the text for headings, bold, links and lists.'),
      h('li', {}, 'Click a photo to replace it, or drop a photo file onto it.'),
      h('li', {}, 'Click a button to change its words or where it goes.'),
      h('li', {}, 'Use Preview to see the draft full size, then Publish to make it live.')));
  return parts;
};

const blockPanel = (E, sel) => {
  const path = E.pathFor(sel);
  const b = E.at(path);
  if (!b) return [head(E, 'Block'), note('This block is no longer on the page.')];
  const title = BLOCK_NAMES[b.type] || 'Block';
  const out = [head(E, title)];
  if (b.type === 'text') out.push(note('Click the words on the page to change them.'));
  else if (b.type === 'image') out.push(photoBox(E, [...path, 'image'], { heading: 'Photo', fit: b.fit || 'cover' }), imageLink(E, path));
  else if (b.type === 'button') out.push(buttonFields(E, path));
  else if (b.type === 'form') out.push(note('Messages from this form go to the church\'s Web3Forms inbox. Forms never send from the editor.'), later('Changing form fields and wording'));
  else if (b.type === 'marquee') {
    const ta = h('textarea', { class: 'inp', rows: '4', disabled: !E.canEdit() });
    ta.value = (b.items || []).join('\n');
    ta.addEventListener('input', () => {
      const items = ta.value.split('\n').map((x) => x.trim()).filter(Boolean);
      if (items.length) E.change((page) => { E.at(path, page).items = items; }, { key: `mq:${path.join('.')}`, refresh: 'frame' });
    });
    out.push(field('Scrolling words', ta, 'One phrase per line.'));
  } else if (b.type === 'gallery') {
    out.push(note('Click a photo below to replace it or change its description.'), galleryGrid(E, sel, b.images || []));
  } else if (b.type === 'instagram') out.push(note('Shows the church\'s latest Instagram posts.'), later('Instagram settings'));
  else if (b.type === 'social') out.push(note('These links come from the site settings.'), later('Site settings'));
  return out;
};

const galleryGrid = (E, sel, images) => h('div', { class: 'thumbs' }, images.map((im, n) => h('button', {
  type: 'button',
  class: `thumb${sel.kind === 'gimg' && sel.n === n ? ' is-on' : ''}`,
  title: `Photo ${n + 1}`,
  onclick: () => E.select({ kind: 'gimg', s: sel.s, id: sel.id || null, n }),
}, h('img', { src: thumbSrc(im.src).replace('/w1000/', '/w300/'), alt: `Photo ${n + 1}`, loading: 'lazy' }))));

const galleryPhotoPanel = (E, sel) => {
  const listPath = E.galleryPath(sel);
  const images = E.at(listPath) || [];
  const n = sel.n;
  if (!images[n]) return [head(E, 'Photo'), note('This photo is no longer on the page.')];
  const nav = h('div', { class: 'row row--between' },
    h('button', { type: 'button', class: 'btn btn--quiet', disabled: n === 0, onclick: () => E.select({ ...sel, n: n - 1 }) }, 'Previous photo'),
    h('button', { type: 'button', class: 'btn btn--quiet', disabled: n === images.length - 1, onclick: () => E.select({ ...sel, n: n + 1 }) }, 'Next photo'));
  return [head(E, sel.id ? 'Slideshow photo' : 'Gallery photo', `Photo ${n + 1} of ${images.length}`), nav, photoBox(E, [...listPath, n], { heading: 'Photo' }), h('h3', { class: 'sub' }, 'All photos'), galleryGrid(E, sel, images)];
};

const itemPanel = (E, sel) => {
  const section = E.at(['sections', sel.s]);
  const L = section && section.list;
  const it = L && L.items[sel.n];
  if (!it) return [head(E, 'Card'), note('This card is no longer on the page.')];
  const banner = L.layout === 'banner-slideshow';
  const name = banner ? 'Slide' : 'Card';
  const out = [head(E, name, `${name} ${sel.n + 1} of ${L.items.length}`), note('Click the title or the words on the page to change them.')];
  const o = L.options || {};
  if (o.isMediaEnabled && it.image) out.push(photoBox(E, ['sections', sel.s, 'list', 'items', sel.n, 'image'], { heading: banner ? 'Slide photo' : 'Photo' }));
  if (o.isButtonEnabled && it.button && it.button.href) out.push(h('h3', { class: 'sub' }, 'Button'), buttonFields(E, ['sections', sel.s, 'list', 'items', sel.n, 'button']));
  return out;
};

const sectionPanel = (E, sel) => {
  const s = E.at(['sections', sel.s]);
  if (!s) return [head(E, 'Section'), note('This section is no longer on the page.')];
  const kind = s.type === 'list' ? (s.list.layout === 'banner-slideshow' ? 'Banner slideshow' : s.list.layout === 'carousel' ? 'Carousel' : 'Card list') : s.type === 'gallery' ? 'Photo grid' : 'Section';
  const out = [head(E, kind, `Section ${sel.s + 1} of ${E.S.page.sections.length}`)];
  const bg = s.background;
  if (bg && bg.image && !bg.video) out.push(photoBox(E, ['sections', sel.s, 'background', 'image'], { heading: 'Background photo' }));
  else if (bg && bg.video) out.push(note('This section has a background video.'), later('Changing background videos'));
  else if (s.type === 'list') out.push(note('Click a card on the page to change its photo or button.'));
  else if (s.type === 'gallery') out.push(note('Click a photo on the page to replace it.'));
  else out.push(note('Click a block inside the section to change it.'));
  out.push(later('Section colors, heights and backgrounds'));
  return out;
};

const sitePanel = (E, sel) => [head(E, sel.part === 'header' ? 'Header and menu' : 'Footer'),
  note(sel.part === 'header' ? 'The logo, menu and header button are the same on every page.' : 'The footer is the same on every page.'),
  later('Site settings, including the menu, logo and footer,')];

const viewingPanel = (E) => {
  const v = E.S.viewing;
  return [h('div', { class: 'pn-head' }, h('div', {}, h('h2', { class: 'pn-title' }, 'Earlier version'), h('p', { class: 'pn-sub' }, dateTime(v.date)))),
    note(v.message),
    note('You are looking at this page as it was then. Nothing changes unless you restore it.'),
    h('div', { class: 'stack' },
      E.canEditPage() ? h('button', { type: 'button', class: 'btn btn--primary', onclick: () => E.restoreViewing() }, 'Restore this version') : null,
      h('button', { type: 'button', class: 'btn', onclick: () => E.stopViewing() }, 'Back to the current page'))];
};

export const renderPanel = (E) => {
  const box = clear(E.ui.panel);
  const S = E.S;
  if (!S.page) return;
  let parts;
  if (S.viewing) parts = viewingPanel(E);
  else if (!S.sel) parts = pagePanel(E);
  else if (S.sel.kind === 'block') parts = blockPanel(E, S.sel);
  else if (S.sel.kind === 'gimg') parts = galleryPhotoPanel(E, S.sel);
  else if (S.sel.kind === 'item') parts = itemPanel(E, S.sel);
  else if (S.sel.kind === 'section') parts = sectionPanel(E, S.sel);
  else parts = sitePanel(E, S.sel);
  if (S.readOnly && !S.viewing) parts.unshift(h('p', { class: 'callout' }, 'Editing is off right now, so this page is for looking only.'));
  box.append(...parts.flat().filter(Boolean));
  box.closest('.side-r').classList.toggle('has-sel', !!S.sel || !!S.viewing);
};
