// New blocks and sections, and where they go on the grid. The section templates are copied from
// the site's own card lists, carousel, banner slideshow and photo grid, so new ones look the same.

export const TEMPLATES = {"cards":{"type":"list","theme":"white","list":{"layout":"simple","title":null,"titleAlign":null,"columns":3,"contentOrder":"media-first","verticalAlign":"top","gap":[100,100],"padding":{"top":"10vmax","bottom":"10vmax"},"fontSizes":{"title":1.2,"body":0.9,"button":0.8},"options":{"maxColumns":3,"isCardEnabled":false,"isMediaEnabled":true,"isTitleEnabled":true,"isBodyEnabled":true,"isButtonEnabled":true,"mediaAspectRatio":"4:3","layoutWidth":"inset","mediaWidth":{"value":100,"unit":"%"},"mediaAlignment":"center","contentWidth":{"value":100,"unit":"%"},"titleAlignment":"center","bodyAlignment":"center","buttonAlignment":"center","titlePlacement":"center","bodyPlacement":"center","buttonPlacement":"center","cardVerticalAlignment":"top","contentOrder":"media-first","verticalPaddingTop":{"value":10,"unit":"vmax"},"verticalPaddingBottom":{"value":10,"unit":"vmax"},"spaceBetweenColumns":{"value":100,"unit":"px"},"spaceBetweenRows":{"value":100,"unit":"px"},"spaceBetweenContentAndMedia":{"value":6,"unit":"%"},"spaceBelowTitle":{"value":6,"unit":"%"},"spaceBelowBody":{"value":6,"unit":"%"},"cardPaddingTop":{"value":20,"unit":"px"},"cardPaddingRight":{"value":20,"unit":"px"},"cardPaddingBottom":{"value":20,"unit":"px"},"cardPaddingLeft":{"value":20,"unit":"px"},"titleFontSize":"heading-2","bodyFontSize":"paragraph-2","buttonFontSize":"button-medium","customOptions":{"customTitleFontSize":{"value":1.2,"unit":"rem"},"customBodyFontSize":{"value":0.9,"unit":"rem"},"customButtonFontSize":{"value":0.8,"unit":"rem"}}},"items":[]}},"carousel":{"type":"list","theme":"white","list":{"layout":"carousel","title":null,"titleAlign":null,"columns":null,"contentOrder":"media-first","verticalAlign":"top","gap":null,"padding":{"top":"10vmax","bottom":"10vmax"},"fontSizes":{"title":1.2,"body":0.9,"button":0.8},"options":{"maxColumns":3,"isCardEnabled":false,"isMediaEnabled":true,"isTitleEnabled":true,"isBodyEnabled":false,"isButtonEnabled":false,"isShowAdjacentSlides":true,"isInfiniteEnabled":true,"isAutoplayEnabled":false,"slideDurationMs":1000,"mediaAspectRatio":"1:1","layoutWidth":"full","mediaWidth":{"value":100,"unit":"%"},"mediaAlignment":"left","contentWidth":{"value":75,"unit":"%"},"titleAlignment":"left","bodyAlignment":"left","buttonAlignment":"left","titlePlacement":"left","bodyPlacement":"left","buttonPlacement":"left","cardVerticalAlignment":"top","contentOrder":"media-first","titleFontSize":"heading-2","bodyFontSize":"paragraph-2","buttonFontSize":"button-medium","customOptions":{"customTitleFontSize":{"value":1.2,"unit":"rem"},"customBodyFontSize":{"value":0.9,"unit":"rem"},"customButtonFontSize":{"value":0.8,"unit":"rem"}},"verticalPaddingTop":{"value":10,"unit":"vmax"},"verticalPaddingBottom":{"value":10,"unit":"vmax"},"spaceBetweenSlides":{"value":20,"unit":"px"},"spaceBetweenContentAndMedia":{"value":6,"unit":"%"},"spaceBelowTitle":{"value":6,"unit":"%"},"spaceBelowBody":{"value":6,"unit":"%"},"cardPaddingTop":{"value":20,"unit":"px"},"cardPaddingRight":{"value":20,"unit":"px"},"cardPaddingBottom":{"value":20,"unit":"px"},"cardPaddingLeft":{"value":20,"unit":"px"},"navigationOffset":{"value":5,"unit":"vw"},"navigationControls":"arrows","navigationPlacement":"center","navigationAlignment":"center","spaceAboveNavigation":{"value":30,"unit":"px"},"progressIndicators":"bars"},"items":[]}},"banner":{"type":"list","theme":"white","background":{"overlayOpacity":0.16},"list":{"layout":"banner-slideshow","title":null,"titleAlign":null,"columns":null,"contentOrder":null,"verticalAlign":null,"gap":null,"padding":{"top":"0vmax","bottom":"0vmax"},"fontSizes":{"title":5.1,"body":1.4,"button":1.3},"options":{"isCardEnabled":false,"isShowAdjacentSlides":false,"isInfiniteEnabled":true,"slideDurationMs":1000,"isMediaEnabled":true,"isTitleEnabled":true,"isBodyEnabled":false,"isButtonEnabled":true,"layoutWidth":"full-bleed","titleAlignment":"center","bodyAlignment":"center","buttonAlignment":"center","cardHorizontalPosition":"center","cardVerticalPosition":"middle","titleFontSize":"heading-2","bodyFontSize":"paragraph-2","buttonFontSize":"button-medium","customOptions":{"customTitleFontSize":{"value":5.1,"unit":"rem"},"customBodyFontSize":{"value":1.4,"unit":"rem"},"customButtonFontSize":{"value":1.3,"unit":"rem"}},"minSlideHeight":{"value":100,"unit":"vh"},"verticalPaddingTop":{"value":0,"unit":"vmax"},"verticalPaddingBottom":{"value":0,"unit":"vmax"},"slideContentPaddingTop":{"value":2,"unit":"%"},"slideContentPaddingRight":{"value":2,"unit":"%"},"slideContentPaddingBottom":{"value":2,"unit":"%"},"slideContentPaddingLeft":{"value":2,"unit":"%"},"spaceBetweenSlides":{"value":0,"unit":"px"},"spaceBelowTitle":{"value":10,"unit":"%"},"spaceBelowBody":{"value":10,"unit":"%"},"cardPaddingTop":{"value":20,"unit":"px"},"cardPaddingRight":{"value":20,"unit":"px"},"cardPaddingBottom":{"value":20,"unit":"px"},"cardPaddingLeft":{"value":20,"unit":"px"},"navigationOffset":{"value":0,"unit":"vw"},"slideContentWidth":{"value":50,"unit":"%"},"navigationControls":"arrows","navigationPlacement":"center","navigationAlignment":"center","progressIndicators":"bars"},"items":[]}},"photos":{"type":"gallery","theme":"white","height":"medium","contentWidth":"wide","alignH":"center","alignV":"middle","backgroundWidth":"full-bleed","gallery":{"layout":"grid","aspectRatio":"square","columns":3,"gutter":24,"width":"inset","lightbox":true,"animation":"fade-up","showCaptions":true,"images":[]}}};

const hex = (n) => [...crypto.getRandomValues(new Uint8Array(Math.ceil(n / 2)))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, n);
export const newBlockId = () => hex(20);
export const newSectionId = () => hex(24);

// Grid lines: desktop has 24 columns between two margin columns (lines 1 to 27), phones have 8
// (lines 1 to 11). Blocks normally sit inside the margins.
export const GRID = {
  desktop: { lines: 27, first: 2, last: 26 },
  mobile: { lines: 11, first: 2, last: 10 },
};
export const MAX_ROW_LINE = 500;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const zTop = (blocks, bp) => Math.max(0, ...blocks.map((b) => (b.layout[bp] && b.layout[bp].z) || 0)) + 1;
const rowsFor = (image, cols, pitch) => {
  // Rows that keep a photo's shape: pitch is how many rows tall one column-width is.
  const ratio = image && image.width && image.height ? image.height / image.width : 2 / 3;
  return Math.max(2, Math.round(cols * pitch * ratio));
};

// Size in columns and rows of a new block on each layout. pitch.desktop and pitch.mobile say how
// tall a column is in rows, measured from the page when it can be (otherwise a typical value).
export const blockSize = (type, extra = {}, pitch = { desktop: 1.4, mobile: 1.2 }) => {
  const first = extra.images && extra.images[0];
  switch (type) {
    case 'text': return { desktop: [10, 3], mobile: [8, 3] };
    case 'image': return { desktop: [8, rowsFor(extra.image, 8, pitch.desktop)], mobile: [8, rowsFor(extra.image, 8, pitch.mobile)] };
    case 'button': return { desktop: [6, 2], mobile: [5, 2] };
    case 'form': return { desktop: [12, 14], mobile: [8, 22] };
    case 'marquee': return { desktop: [26, 3], mobile: [10, 3], edge: true };
    case 'instagram': return { desktop: [24, 7], mobile: [8, 16] };
    case 'social': return { desktop: [6, 2], mobile: [6, 2] };
    case 'gallery': return { desktop: [12, rowsFor(first, 12, pitch.desktop) + 3], mobile: [8, rowsFor(first, 8, pitch.mobile) + 3] };
    default: return { desktop: [8, 4], mobile: [8, 4] };
  }
};

// What a new block holds, before it is placed.
export const blockContent = (type, extra = {}) => {
  switch (type) {
    case 'text': return { html: '<p>Type your words here.</p>' };
    case 'image': return { image: extra.image, fit: 'cover' };
    case 'button': return { text: 'Button', href: '/', newWindow: false, size: 'medium', variant: 'primary', align: 'center', stretch: false };
    case 'form': return {
      form: {
        name: '',
        fields: [
          { id: `name-${hex(12)}`, type: 'name', label: 'Name', required: true, parts: [{ key: 'first', label: 'First Name' }, { key: 'last', label: 'Last Name' }] },
          { id: `email-${hex(12)}`, type: 'email', label: 'Email', required: true },
          { id: `textarea-${hex(12)}`, type: 'textarea', label: 'Message', required: false },
        ],
        submitLabel: 'Submit',
        successMessage: 'Thank you!',
        heading: null,
        description: null,
      },
    };
    case 'marquee': return { items: ['Your words here'], textStyle: 'heading-1', speed: 0.5, direction: 'left', waveFrequency: 4, waveIntensity: 0, pauseOnHover: false, link: null, fontSize: 3.5, itemGap: 0.5 };
    case 'instagram': return { handle: 'kardiachurch' };
    case 'social': return {};
    case 'gallery': return { design: 'slideshow', autoplay: true, autoplaySeconds: 3, controls: true, thumbnails: true, thumbnailHeight: 80, squareThumbs: true, images: extra.images };
    default: return {};
  }
};

const readsBefore = (a, b) => a.row[0] < b.row[0] || (a.row[0] === b.row[0] && a.col[0] < b.col[0]);

// Puts a block into the phone layout's single column in reading order (the desktop order, top
// to bottom and left to right), moving the blocks after it down to make room.
export const stackOnPhone = (section, block, rowsTall, cols = [2, 10]) => {
  const others = section.blocks.filter((b) => b !== block && b.layout.mobile && b.layout.desktop);
  const before = others.filter((b) => readsBefore(b.layout.desktop, block.layout.desktop));
  const at = before.length ? Math.max(...before.map((b) => b.layout.mobile.row[1])) : 1;
  let shifted = false;
  for (const b of others) {
    const m = b.layout.mobile;
    if (m.row[0] >= at) { m.row = [m.row[0] + rowsTall, m.row[1] + rowsTall]; shifted = true; }
  }
  block.layout.mobile = { row: [at, at + rowsTall], col: cols, z: zTop(others, 'mobile') };
  const rows = section.grid.rows;
  rows.mobile = Math.max(rows.mobile + (shifted ? rowsTall : 0), at + rowsTall - 1);
};

// The clicked row, or the nearest row below it where the new block covers no other block (below
// the lowest block there is always room). The editor can drag it anywhere afterward.
const freeRow = (section, bp, col, row, hgt) => {
  const hits = (r) => section.blocks.some((b) => {
    const l = b.layout[bp];
    return l && l.col[0] < col[1] && col[0] < l.col[1] && l.row[0] < r + hgt && r < l.row[1];
  });
  const end = Math.min(MAX_ROW_LINE - hgt, Math.max(row, rowBelowAll(section, bp)));
  for (let r = row; r <= end; r++) if (!hits(r)) return r;
  return row;
};

// The first row below every block on a layout.
export const rowBelowAll = (section, bp) => Math.max(1, ...section.blocks.map((b) => (b.layout[bp] ? b.layout[bp].row[1] : 1)));

// Makes a block and places it in a grid section. at is { bp, col, row }: the grid cell the
// editor clicked on the layout they are looking at (or null for the bottom of the section).
export const placeNewBlock = (section, type, extra, at, pitch) => {
  const size = blockSize(type, extra, pitch);
  const bp = at ? at.bp : 'desktop';
  const other = bp === 'desktop' ? 'mobile' : 'desktop';
  const block = { id: newBlockId(), type, layout: {}, ...blockContent(type, extra) };
  const put = (which, cell) => {
    const g = GRID[which];
    const [w, hgt] = size[which];
    const lo = size.edge ? 1 : g.first;
    const hi = size.edge ? g.lines : g.last;
    const c0 = clamp(cell ? cell.col : lo, lo, Math.max(lo, hi - w));
    const c1 = Math.min(hi, c0 + w);
    let r0 = clamp(cell ? cell.row : rowBelowAll(section, which), 1, MAX_ROW_LINE - hgt);
    if (cell) r0 = freeRow(section, which, [c0, c1], r0, hgt);
    block.layout[which] = { row: [r0, r0 + hgt], col: [c0, c1], z: zTop(section.blocks, which) };
  };
  put(bp, at);
  if (bp === 'desktop') {
    stackOnPhone(section, block, size.mobile[1], size.edge ? [1, 11] : [2, 2 + size.mobile[0]]);
  } else {
    put(other, null);
  }
  section.blocks.push(block);
  for (const which of ['desktop', 'mobile']) {
    section.grid.rows[which] = Math.max(section.grid.rows[which], block.layout[which].row[1] - 1);
  }
  return block;
};

// A copy of a block, just below the original on both layouts and on top of everything.
export const copyBlock = (section, block) => {
  const copy = structuredClone(block);
  copy.id = newBlockId();
  for (const bp of ['desktop', 'mobile']) {
    const l = copy.layout[bp];
    if (!l) continue;
    const h = l.row[1] - l.row[0];
    const r0 = Math.min(l.row[1], MAX_ROW_LINE - h);
    l.row = [r0, r0 + h];
    l.z = zTop(section.blocks, bp);
  }
  section.blocks.splice(section.blocks.indexOf(block) + 1, 0, copy);
  for (const bp of ['desktop', 'mobile']) {
    if (copy.layout[bp]) section.grid.rows[bp] = Math.max(section.grid.rows[bp], copy.layout[bp].row[1] - 1);
  }
  return copy;
};

// Bring Forward and Send Back: swaps a block with its neighbor in the stacking order on one layout,
// then numbers that layout's blocks 1, 2, 3 in order, so equal numbers never hide the change.
export const stackOrder = (section, bp) => section.blocks
  .map((b, i) => ({ b, i, z: (b.layout[bp] && b.layout[bp].z) || 0 }))
  .sort((a, b) => a.z - b.z || a.i - b.i)
  .map((x) => x.b);

export const restack = (section, block, bp, step) => {
  const order = stackOrder(section, bp);
  const i = order.indexOf(block);
  const j = i + step;
  if (i < 0 || j < 0 || j >= order.length) return false;
  [order[i], order[j]] = [order[j], order[i]];
  order.forEach((b, n) => { if (b.layout[bp]) b.layout[bp].z = n + 1; });
  return true;
};

// ---------- sections ----------

const placeholderCards = (n, what) => Array.from({ length: n }, (_, i) => ({
  title: `${what} ${i + 1}`,
  description: '<p>A few words about this.</p>',
  image: null,
  button: null,
}));

// kind: blank, cards, carousel, banner, photos. images: photos chosen for it (may be empty).
export const newSection = (kind, images = []) => {
  if (kind === 'blank') {
    return {
      id: newSectionId(), type: 'grid', theme: 'white', height: 'small', contentWidth: 'wide', alignH: 'center', alignV: 'middle', backgroundWidth: 'full-bleed',
      grid: { rows: { mobile: 8, desktop: 8 } }, blocks: [],
    };
  }
  const t = structuredClone(TEMPLATES[kind]);
  t.id = newSectionId();
  if (kind === 'photos') {
    t.gallery.images = images;
    return t;
  }
  const L = t.list;
  L.options.isButtonEnabled = false;
  if (kind === 'banner') {
    L.items = (images.length ? images : [null]).map((image, i) => ({ title: `Slide ${i + 1}`, description: null, image, button: null }));
    return t;
  }
  const what = kind === 'carousel' ? 'Slide' : 'Card';
  if (images.length) {
    L.items = images.map((image, i) => ({ title: `${what} ${i + 1}`, description: '<p>A few words about this.</p>', image, button: null }));
  } else {
    L.items = placeholderCards(3, what);
    L.options.isMediaEnabled = false;
  }
  // The carousel template shows titles only; new slides show their words too.
  L.options.isBodyEnabled = true;
  return t;
};

// A copy of a section with new ids, so the editor can tell the two apart.
export const copySection = (s) => {
  const c = structuredClone(s);
  c.id = newSectionId();
  if (Array.isArray(c.blocks)) c.blocks.forEach((b) => { b.id = newBlockId(); });
  return c;
};

// The wavy edge most sections on the site use: a dashed line in the dark accent color.
export const newDivider = (type) => ({
  type,
  width: { unit: 'vw', value: 100 },
  height: { unit: 'vw', value: 6 },
  isFlipX: false,
  isFlipY: false,
  offset: { unit: 'px', value: 0 },
  stroke: {
    style: 'dashed',
    color: { type: 'SITE_PALETTE_COLOR', sitePaletteColor: { colorName: 'darkAccent', alphaModifier: 1 } },
    thickness: { unit: 'px', value: 15 },
    dashLength: { unit: 'px', value: 5 },
    gapLength: { unit: 'px', value: 15 },
    linecap: 'square',
  },
});
