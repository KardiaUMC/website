// Checks a page before it is published and cleans every piece of text in it. The editor runs the
// same cleaning in the browser; this second pass means nothing unsafe reaches the public site even
// if someone sends the Worker a page by hand.

import { sanitizeHtml, sanitizeText, safeHref } from '../../src/render/sanitize.js';

const SECTION_TYPES = new Set(['grid', 'list', 'gallery']);
const BLOCK_TYPES = new Set(['text', 'image', 'button', 'form', 'marquee', 'instagram', 'social', 'gallery']);
const RICH_KEYS = new Set(['html', 'description']);
const PLAIN_KEYS = new Set(['title', 'text', 'alt', 'label', 'submitLabel', 'heading', 'name']);
export const MEDIA_RE = /^\/media\/(?:video\/)?[a-z0-9][a-z0-9._-]{0,120}$/i;
export const MEDIA_NAME_RE = /^[a-z0-9][a-z0-9-]{0,80}\.(?:jpg|png)$/;
export const VIDEO_NAME_RE = /^[a-z0-9][a-z0-9-]{0,80}\.mp4$/;
export const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,80}$/;
const MAX_CHARS = 50_000;

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isGap = (v) => v === undefined || v === null || isNum(v) || /^\d{1,3}(?:\.\d+)?$/.test(String(v));

const gridLine = (v, max) => Array.isArray(v) && v.length === 2 && v.every((n) => Number.isInteger(n) && n >= 1 && n <= max) && v[0] < v[1];

const checkLayout = (layout, where, errors) => {
  if (!isObj(layout)) { errors.push(`${where}: missing its place on the grid`); return; }
  for (const [bp, cols] of [['desktop', 27], ['mobile', 11]]) {
    const l = layout[bp];
    if (!l) continue;
    if (!gridLine(l.col, cols) || !gridLine(l.row, 500)) errors.push(`${where}: its ${bp} position is off the grid`);
    // These go straight into the page's styles, so they must be plain numbers.
    if (l.z !== undefined && !Number.isInteger(l.z)) errors.push(`${where}: its ${bp} stacking order is not a number`);
  }
};

// Walks the page, cleaning text in place and collecting problems.
const clean = (node, path, errors) => {
  if (Array.isArray(node)) { node.forEach((v, i) => clean(v, `${path}[${i}]`, errors)); return; }
  if (!isObj(node)) return;
  if (typeof node.src === 'string') {
    for (const k of ['width', 'height']) if (node[k] != null && !isNum(node[k])) errors.push(`${path}.${k}: is not a number`);
  }
  for (const [k, v] of Object.entries(node)) {
    if (typeof v === 'string') {
      if (v.length > MAX_CHARS) errors.push(`${path}.${k}: is too long`);
      if (RICH_KEYS.has(k)) node[k] = sanitizeHtml(v);
      else if (k === 'href') { if (!safeHref(v)) node[k] = ''; }
      else if (k === 'src' || k === 'poster') { if (!MEDIA_RE.test(v)) errors.push(`${path}.${k}: is not a photo or video on this site`); }
      else if (PLAIN_KEYS.has(k)) node[k] = sanitizeText(v);
    } else if (isObj(v) || Array.isArray(v)) {
      clean(v, `${path}.${k}`, errors);
    }
  }
};

// Returns { page, errors }. The page comes back cleaned; errors are in plain words.
export const checkPage = (page, slug) => {
  const errors = [];
  if (!isObj(page)) return { page, errors: ['The page could not be read.'] };
  if (page.slug !== slug) errors.push('The page does not match its address.');
  if (typeof page.path !== 'string' || !page.path.startsWith('/')) errors.push('The page has no web address.');
  if (typeof page.title !== 'string' || !page.title.trim()) errors.push('The page needs a title.');
  if (!Array.isArray(page.sections)) return { page, errors: [...errors, 'The page has no sections.'] };
  if (page.sections.length > 200) errors.push('The page has too many sections.');
  page.sections.forEach((s, i) => {
    const where = `Section ${i + 1}`;
    if (!isObj(s) || !SECTION_TYPES.has(s.type)) { errors.push(`${where}: unknown kind of section`); return; }
    if (isObj(s.background) && s.background.overlayOpacity != null) {
      const o = s.background.overlayOpacity;
      if (!(isNum(o) && o >= 0 && o <= 1)) errors.push(`${where}: its background shade is not a number from 0 to 1`);
    }
    if (s.type === 'grid') {
      const r = isObj(s.grid) && s.grid.rows;
      if (!isObj(r) || ![r.mobile, r.desktop].every((n) => Number.isInteger(n) && n >= 1 && n < 500)) errors.push(`${where}: its number of rows is missing`);
      const gap = isObj(s.grid) ? s.grid.gap : undefined;
      if (!(Array.isArray(gap) ? gap.every(isGap) : isGap(gap))) errors.push(`${where}: its spacing is not a number`);
      if (!Array.isArray(s.blocks)) errors.push(`${where}: has no blocks`);
      else {
        s.blocks.forEach((b, j) => {
          if (!isObj(b) || !BLOCK_TYPES.has(b.type)) errors.push(`${where}, block ${j + 1}: unknown kind of block`);
          else {
            checkLayout(b.layout, `${where}, block ${j + 1}`, errors);
            if (b.thumbnailHeight != null && !isNum(b.thumbnailHeight)) errors.push(`${where}, block ${j + 1}: its thumbnail size is not a number`);
          }
        });
        const ids = s.blocks.map((b) => b && b.id);
        if (ids.some((id) => typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) || new Set(ids).size !== ids.length) errors.push(`${where}: two blocks have the same name`);
      }
    }
    if (s.type === 'list' && !(isObj(s.list) && Array.isArray(s.list.items))) errors.push(`${where}: its list is missing`);
    if (s.type === 'gallery' && !(isObj(s.gallery) && Array.isArray(s.gallery.images))) errors.push(`${where}: its photos are missing`);
    // A list's heading is rich text stored under "title".
    if (s.type === 'list' && isObj(s.list) && typeof s.list.title === 'string') s.list.title = sanitizeHtml(s.list.title);
  });
  const listTitles = page.sections.map((s) => (s && s.type === 'list' && s.list ? s.list.title : undefined));
  clean(page.sections, 'sections', errors);
  // clean() treats "title" as plain text; put the list headings (rich text) back.
  page.sections.forEach((s, i) => { if (listTitles[i] !== undefined) s.list.title = listTitles[i]; });
  if (typeof page.title === 'string') page.title = sanitizeText(page.title).slice(0, 200);
  if (isObj(page.seo)) clean(page.seo, 'seo', errors);
  return { page, errors };
};

// Every /media/ file a page uses.
export const mediaUsed = (page) => {
  const found = new Set();
  const walk = (n) => {
    if (Array.isArray(n)) n.forEach(walk);
    else if (isObj(n)) for (const [k, v] of Object.entries(n)) {
      if ((k === 'src' || k === 'poster') && typeof v === 'string' && v.startsWith('/media/')) found.add(v.slice('/media/'.length));
      else walk(v);
    }
  };
  walk(page);
  return [...found];
};

// New photos need a description for screen readers before they go live.
export const missingAlt = (page, names) => {
  const wanted = new Set(names.filter((n) => !n.startsWith('video/')).map((n) => `/media/${n}`));
  let count = 0;
  const walk = (n) => {
    if (Array.isArray(n)) n.forEach(walk);
    else if (isObj(n)) {
      if (typeof n.src === 'string' && wanted.has(n.src) && !String(n.alt || '').trim()) count++;
      Object.values(n).forEach(walk);
    }
  };
  walk(page.sections);
  return count;
};

// How page files are written, matching the rest of the repo.
export const pageFileText = (page) => JSON.stringify(page, null, 1);
