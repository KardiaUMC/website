// The settings panel on the right: what can be changed about whatever is selected on the page.

import { h, clear, dateTime } from './dom.js';
import { linkFields } from './links.js';
import { newDivider } from './blueprints.js';
import { MAX_VIDEO_MB } from './photos.js';

const BLOCK_NAMES = { text: 'Text', image: 'Photo', button: 'Button', form: 'Form', marquee: 'Scrolling text', instagram: 'Instagram', social: 'Social links', gallery: 'Photo slideshow' };

const note = (...t) => h('p', { class: 'note' }, ...t);
const later = (what) => note(`${what} arrive in a later version of the editor.`);

// A preview address for a photo, small copy when there is one.
export const thumbSrc = (src, big = false) => {
  if (!src) return '';
  const name = src.replace(/^\/media\//, '');
  return `/preview-media/media/${big || /\//.test(name) ? '' : 'w1000/'}${name}`;
};

const button = (label, onclick, { cls = 'btn', disabled = false } = {}) => h('button', { type: 'button', class: cls, onclick, disabled }, label);

// A button that opens the file chooser (a label, so the chooser opens straight from the click).
const fileButton = (label, accept, onFile, { cls = 'btn', disabled = false } = {}) => {
  const input = h('input', { type: 'file', accept, class: 'sr-input', disabled });
  input.addEventListener('change', () => { const f = input.files[0]; input.value = ''; if (f) onFile(f); });
  return h('label', { class: `${cls}${disabled ? ' is-disabled' : ''}` }, label, input);
};

const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif';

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
  const lay = E.bigScreen();
  parts.push(h('h3', { class: 'sub' }, 'How to edit'),
    h('ul', { class: 'tips' },
      h('li', {}, 'Click any words on the page to change them. A bar appears above the text for headings, bold, links and lists.'),
      h('li', {}, 'Click a photo to replace it, or drop a photo file onto it.'),
      h('li', {}, 'Click a button to change its words or where it goes.'),
      lay ? h('li', {}, 'Drag a block to move it, and drag its corners or sides to resize it. Text blocks move by the Move tab above them.') : null,
      lay ? h('li', {}, 'To add a section, point at the line between two sections and press Add section. Click the background of a section for its colors, height and edge.') : null,
      lay ? h('li', {}, 'Desktop and Phone each have their own layout. Arrange each one in its own view.') : null,
      h('li', {}, 'Use Preview to see the draft full size, then Publish to make it live.')),
    lay ? null : note('Moving blocks and changing layouts works on a computer or tablet. On a phone you can change words and photos.'));
  return parts.filter(Boolean);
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
  out.push(arrange(E, sel, b));
  return out;
};

// Moving, stacking, copying and removing a block.
const arrange = (E, sel, b) => {
  if (!E.canEdit()) return null;
  if (!E.bigScreen()) return note('Moving, resizing and adding blocks works on a computer or tablet.');
  if (!E.canLayout()) return null;
  const place = E.stackPlace(sel);
  const phone = E.layoutName() === 'phone';
  return h('div', { class: 'arrange' },
    h('h3', { class: 'sub' }, 'Arrange'),
    h('p', { class: 'hint' }, b.type === 'text' ? 'Drag the Move tab above the block to move it.' : 'Drag the block to move it.', ' Drag a corner or side to resize it. The arrow keys move it one step.'),
    h('p', { class: 'hint' }, phone
      ? 'You are arranging the phone layout. The desktop layout stays as it is.'
      : 'You are arranging the desktop layout. Phones have a layout of their own: switch to Phone to arrange it.'),
    h('div', { class: 'row' },
      button('Bring forward', () => E.restackBlock(sel, 1), { disabled: !place || place.at === place.of }),
      button('Send back', () => E.restackBlock(sel, -1), { disabled: !place || place.at === 1 })),
    h('div', { class: 'row' },
      button('Copy', () => E.duplicateBlock(sel)),
      button('Remove', () => E.removeBlock(sel), { cls: 'btn btn--bad' })));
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

const THEME_NAMES = { white: 'White', black: 'Black', dark: 'Dark', bright: 'Bright' };
const HEIGHTS = [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large'], ['custom', 'Custom']];
const LINE_COLORS = [['theme', 'Same as the words'], ['accent', 'Accent'], ['darkAccent', 'Dark accent'], ['lightAccent', 'Light accent'], ['black', 'Black'], ['white', 'White']];

const selectField = (label, options, value, onChange, hint) => {
  const sel = h('select', { class: 'inp' }, options.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));
  sel.addEventListener('change', () => onChange(sel.value));
  return field(label, sel, hint);
};

const checkField = (label, checked, onChange) => {
  const box = h('input', { type: 'checkbox', checked });
  box.addEventListener('change', () => onChange(box.checked));
  return h('label', { class: 'check' }, box, label);
};

// A slider. onInput runs while it moves; onDone once it is let go.
const rangeField = (label, { min, max, step = 1, value, unit = '' }, onInput, onDone) => {
  const out = h('output', { class: 'range-val' }, `${value}${unit}`);
  const r = h('input', { type: 'range', class: 'range', min: String(min), max: String(max), step: String(step), value: String(value) });
  r.addEventListener('input', () => { out.textContent = `${r.value}${unit}`; onInput(Number(r.value)); });
  r.addEventListener('change', () => onDone(Number(r.value)));
  const id = `f${Math.random().toString(36).slice(2, 8)}`;
  r.id = id;
  return h('div', { class: 'fld' }, h('label', { class: 'lbl lbl--row', for: id }, h('span', {}, label), out), r);
};

const segment = (label, options, value, onPick) => h('div', { class: 'fld' },
  h('span', { class: 'lbl' }, label),
  h('div', { class: 'seg seg--panel', role: 'group', 'aria-label': label }, options.map(([v, t]) => h('button', {
    type: 'button', class: 'seg-btn', 'aria-pressed': String(v === value), onclick: () => onPick(v),
  }, t))));

const secEl = (E, s) => (E.frames.doc ? E.frames.doc.querySelectorAll('main > section.sec')[s] : null);

const themeFields = (E, sel, s) => {
  const themes = E.S.site.themes || {};
  const cur = s.theme || 'white';
  return h('div', {},
    h('h3', { class: 'sub' }, 'Colors'),
    h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Section colors' }, Object.keys(themes).map((name) => {
      const t = themes[name];
      return h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(name === cur), class: `swatch${name === cur ? ' is-on' : ''}`,
        onclick: () => { E.updateSection(sel.s, (sec) => { sec.theme = name; }); E.renderPanel(); },
      }, h('span', { class: 'swatch-chip', style: { background: t['--siteBackgroundColor'], color: t['--headingLargeColor'] || t['--paragraphMediumColor'] } }, 'Aa'),
      h('span', {}, THEME_NAMES[name] || name));
    })));
};

const heightFields = (E, sel, s) => {
  const height = HEIGHTS.some(([v]) => v === s.height) ? s.height : 'custom';
  const parts = [h('h3', { class: 'sub' }, 'Height'),
    selectField('Section height', HEIGHTS, height, (v) => {
      E.updateSection(sel.s, (sec) => { sec.height = v; if (v === 'custom' && typeof sec.customHeight !== 'number') sec.customHeight = 0; });
      E.renderPanel();
    }, 'Small, Medium and Large fill a third, two thirds or all of the screen. A section always grows to fit what is in it.')];
  if (height === 'custom') {
    parts.push(rangeField('Least height', { min: 0, max: 100, value: s.customHeight || 0, unit: '% of the screen' },
      (v) => E.updateSection(sel.s, (sec) => { sec.customHeight = v; }, { key: 'height', refresh: 'none' }),
      () => E.redraw()));
  }
  parts.push(segment('Content sits at the', [['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']], s.alignV || 'middle', (v) => {
    E.updateSection(sel.s, (sec) => { sec.alignV = v; });
    E.renderPanel();
  }));
  return h('div', {}, parts);
};

// The shade over a background photo (and over banner slides) that keeps words readable.
const shadeField = (E, sel, s, label) => rangeField(label, { min: 0, max: 90, step: 5, value: Math.round(((s.background && s.background.overlayOpacity) || 0) * 100), unit: '%' },
  (v) => {
    E.updateSection(sel.s, (sec) => { sec.background = { ...(sec.background || {}), overlayOpacity: v / 100 }; }, { key: 'shade', refresh: 'none' });
    const el = secEl(E, sel.s);
    if (el) el.querySelectorAll('.sec-overlay').forEach((o) => { o.style.opacity = String(v / 100); });
  },
  () => E.redraw());

const backgroundFields = (E, sel, s, lay) => {
  if (s.type === 'gallery') return null;
  if (s.type === 'list' && s.list.layout === 'banner-slideshow') {
    return lay ? h('div', {}, h('h3', { class: 'sub' }, 'Background'), shadeField(E, sel, s, 'Darken the slides')) : null;
  }
  const bg = s.background || {};
  if (bg.image && !bg.video) {
    return h('div', {},
      photoBox(E, ['sections', sel.s, 'background', 'image'], { heading: 'Background photo' }),
      lay ? shadeField(E, sel, s, 'Darken the photo') : null,
      lay ? h('div', { class: 'row' }, button('Remove the background photo', () => E.removeBackground(sel.s), { cls: 'btn btn--quiet' })) : null);
  }
  if (bg.video) {
    return h('div', {},
      h('h3', { class: 'sub' }, 'Background video'),
      bg.video.poster ? h('img', { class: 'poster', src: thumbSrc(bg.video.poster), alt: '' }) : null,
      note('The video plays without sound and starts over when it ends.'),
      lay ? h('div', { class: 'row' },
        fileButton('Replace the video', 'video/mp4', (f) => E.setBackgroundVideo(sel.s, f)),
        button('Remove it', () => E.removeBackground(sel.s), { cls: 'btn btn--quiet' })) : null,
      lay ? h('p', { class: 'hint' }, `An MP4 file of at most ${MAX_VIDEO_MB} MB.`) : null);
  }
  if (!lay) return null;
  return h('div', {},
    h('h3', { class: 'sub' }, 'Background'),
    h('div', { class: 'row' },
      fileButton('Add a photo', PHOTO_ACCEPT, (f) => E.setBackgroundPhoto(sel.s, f)),
      fileButton('Add a video', 'video/mp4', (f) => E.setBackgroundVideo(sel.s, f))),
    h('p', { class: 'hint' }, `A video must be an MP4 file of at most ${MAX_VIDEO_MB} MB. Short, calm clips work best.`));
};

const edgeFields = (E, sel, s) => {
  const d = s.divider;
  const type = d && d.type !== 'none' ? d.type : 'none';
  const set = (fn, opts) => E.updateSection(sel.s, (sec) => fn(sec.divider), opts);
  const parts = [h('h3', { class: 'sub' }, 'Bottom edge'),
    selectField('Shape', [['none', 'Straight'], ['wavy', 'Wavy'], ['rounded', 'Rounded']], type, (v) => {
      E.updateSection(sel.s, (sec) => {
        if (v === 'none') delete sec.divider;
        else if (!sec.divider || sec.divider.type === 'none') sec.divider = newDivider(v);
        else sec.divider.type = v;
      });
      E.renderPanel();
    })];
  if (type === 'none') return h('div', {}, parts);
  const st = d.stroke || {};
  const line = st.style && st.style !== 'none' ? st.style : 'none';
  parts.push(rangeField('Size', { min: 1, max: 20, value: (d.height && d.height.value) || 6 }, (v) => set((x) => { x.height = { unit: 'vw', value: v }; }, { key: 'edge-h', refresh: 'none' }), () => E.redraw()),
    checkField('Flip it sideways', !!d.isFlipX, (v) => set((x) => { x.isFlipX = v; })),
    type === 'rounded' ? checkField('Curve the other way', !!d.isFlipY, (v) => set((x) => { x.isFlipY = v; })) : null,
    selectField('Line along the edge', [['none', 'No line'], ['solid', 'Solid'], ['dashed', 'Dashed']], line, (v) => {
      set((x) => { x.stroke = { ...newDivider(x.type).stroke, ...(x.stroke || {}), style: v }; });
      E.renderPanel();
    }));
  if (line !== 'none') {
    const c = st.color || {};
    const colorName = c.type === 'SITE_PALETTE_COLOR' && c.sitePaletteColor ? c.sitePaletteColor.colorName : 'theme';
    parts.push(selectField('Line color', LINE_COLORS, colorName, (v) => set((x) => {
      x.stroke.color = v === 'theme' ? { type: 'THEME_COLOR' } : { type: 'SITE_PALETTE_COLOR', sitePaletteColor: { colorName: v, alphaModifier: 1 } };
    })),
    rangeField('Line thickness', { min: 1, max: 30, value: (st.thickness && st.thickness.value) || 1, unit: ' px' },
      (v) => set((x) => { x.stroke.thickness = { unit: 'px', value: v }; }, { key: 'edge-t', refresh: 'none' }), () => E.redraw()));
  }
  return h('div', {}, parts);
};

const sectionActions = (E, sel, n) => h('div', {},
  h('h3', { class: 'sub' }, 'Section'),
  h('div', { class: 'row' },
    button('Move up', () => E.moveSection(sel.s, -1), { disabled: sel.s === 0 }),
    button('Move down', () => E.moveSection(sel.s, 1), { disabled: sel.s === n - 1 })),
  h('div', { class: 'row' },
    button('Copy', () => E.duplicateSection(sel.s)),
    button('Remove', () => E.removeSection(sel.s), { cls: 'btn btn--bad' })),
  h('div', { class: 'row' },
    button('Add a section above', () => E.addSection(sel.s), { cls: 'btn btn--quiet' }),
    button('Add a section below', () => E.addSection(sel.s + 1), { cls: 'btn btn--quiet' })));

const SECTION_NAMES = { 'banner-slideshow': 'Banner slideshow', carousel: 'Carousel', simple: 'Card list' };

const sectionPanel = (E, sel) => {
  const s = E.at(['sections', sel.s]);
  if (!s) return [head(E, 'Section'), note('This section is no longer on the page.')];
  let kind = 'Section';
  if (s.type === 'list') kind = SECTION_NAMES[s.list.layout] || 'Card list';
  else if (s.type === 'gallery') kind = 'Photo grid';
  const n = E.S.page.sections.length;
  const lay = E.canLayout();
  const out = [head(E, kind, `Section ${sel.s + 1} of ${n}`)];
  if (s.type === 'list') out.push(note('Click a card on the page to change its words, photo or button.'));
  else if (s.type === 'gallery') out.push(note('Click a photo on the page to replace it.'));
  else out.push(note(lay ? 'Click a block to change it. To add one, click an empty spot in the section, then press Add block.' : 'Click a block inside the section to change it.'));
  if (s.type === 'grid' && lay) out.push(h('div', { class: 'row' }, button('Add a block', () => E.addBlock(sel.s), { cls: 'btn btn--primary' })));
  out.push(backgroundFields(E, sel, s, lay));
  if (!E.canEdit()) return out;
  if (!E.bigScreen()) { out.push(note('Colors, heights, backgrounds and edges can be changed on a computer or tablet.')); return out; }
  if (!lay) return out;
  out.push(themeFields(E, sel, s));
  if (s.type === 'grid') out.push(heightFields(E, sel, s));
  out.push(edgeFields(E, sel, s), sectionActions(E, sel, n));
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
