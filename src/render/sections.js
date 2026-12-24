// Section renderers: grid (free-form blocks), list (cards, carousel, banner slideshow) and gallery.
// Spacing rules follow the Squarespace theme this site came from, measured on the live pages.

import { esc, attrs, style, url, richText, img, cssLen } from './util.js';
import { renderBlock, button } from './blocks.js';

const HEIGHT_VH = { small: 33, medium: 66, large: 100 };
const PAD_MIDDLE = { small: 3.3, medium: 6.6, large: 10 }; // vmax, top and bottom
const PAD_EDGE = { small: 6.6, medium: 13.2, large: 20 }; // vmax, the far side when aligned top or bottom

const strokeColor = (c, colors) => {
  if (!c || c.type !== 'SITE_PALETTE_COLOR') return 'var(--section-divider-stroke-color)';
  const name = c.sitePaletteColor && c.sitePaletteColor.colorName;
  return colors[name] ? `var(--${name})` : 'var(--section-divider-stroke-color)';
};

// Divider: data for site.js, which draws the clip and the stroke at the current size.
const dividerData = (ctx, d) => {
  if (!d) return null;
  const s = d.stroke || {};
  return {
    type: d.type,
    h: d.type === 'none' ? 0 : d.height.value, // vw
    w: d.width.value, // vw
    offset: (d.offset && d.offset.value) || 0,
    flipX: !!d.isFlipX,
    flipY: !!d.isFlipY,
    stroke: s.style && s.style !== 'none' ? s.style : null,
    t: (s.thickness && s.thickness.value) || 0,
    dash: (s.dashLength && s.dashLength.value) || 5,
    gap: (s.gapLength && s.gapLength.value) || 15,
    cap: s.linecap || 'square',
    color: strokeColor(s.color, ctx.site.colors),
  };
};

// Padding above and below a grid section's content.
const gridPadding = (s) => {
  const h = s.height;
  if (h === 'custom') {
    const v = (s.customHeight || 0) / 10;
    return [`${v}vmax`, `${v}vmax`];
  }
  if (!HEIGHT_VH[h]) return ['0px', '0px'];
  if (s.alignV === 'top') return ['var(--pad)', `${PAD_EDGE[h]}vmax`];
  if (s.alignV === 'bottom') return [`${PAD_EDGE[h]}vmax`, 'var(--pad)'];
  return [`${PAD_MIDDLE[h]}vmax`, `${PAD_MIDDLE[h]}vmax`];
};

const minHeight = (s) => (s.height === 'custom' ? `${s.customHeight || 0}vh` : HEIGHT_VH[s.height] ? `${HEIGHT_VH[s.height]}vh` : null);

// Background image or video, with the theme's overlay color on top.
const background = (ctx, s, eager) => {
  const bg = s.background;
  let media = '';
  if (bg && bg.video) {
    media = `<video class="sec-video" autoplay muted loop playsinline preload="metadata"${attrs({
      poster: url(ctx, bg.video.poster),
      'data-rate': bg.video.playbackSpeed && bg.video.playbackSpeed !== 1 ? bg.video.playbackSpeed : null,
    })}><source src="${esc(url(ctx, bg.video.src))}" type="video/mp4"></video>`;
  } else if (bg && bg.image) {
    media = img(ctx, bg.image, { cls: 'sec-img', sizes: '100vw', lazy: !eager });
  }
  // The old site draws no overlay over a background video, only over images.
  const overlay = bg && bg.overlayOpacity && !bg.video ? `<div class="sec-overlay" style="opacity:${bg.overlayOpacity}"></div>` : '';
  return `<div class="sec-bg">${media}${overlay}</div>`;
};

const open = (ctx, s, i, kind, extraStyle = {}, extraClass = '') => {
  const div = dividerData(ctx, s.divider);
  const st = {
    '--z': ctx.sectionCount - i,
    '--div-h': div && div.h ? `${div.h}vw` : null,
    '--prev-div': ctx.prevDivider ? `${ctx.prevDivider}vw` : null,
    ...extraStyle,
  };
  ctx.prevDivider = div ? div.h : 0;
  const cls = ['sec', `sec--${kind}`, div ? 'has-div' : '', s.backgroundWidth === 'inset' ? 'bg-inset' : '', extraClass].filter(Boolean).join(' ');
  return `<section${attrs({ class: cls, 'data-id': s.id, 'data-theme': s.theme || 'white', 'data-div': div ? JSON.stringify(div) : null, style: style(st) })}>`;
};

// ---------- grid ----------

const gridSection = (ctx, s, i) => {
  const [pt, pb] = gridPadding(s);
  const va = s.alignV === 'top' ? 'flex-start' : s.alignV === 'bottom' ? 'flex-end' : 'center';
  const head = open(ctx, s, i, 'grid', { '--min-h': minHeight(s), '--pt': pt, '--pb': pb, '--va': va });
  const blocks = (s.blocks || []).map((b) => renderBlock(ctx, b)).join('\n');
  const { rows, gap } = s.grid;
  const feStyle = style({ '--rows-m': rows.mobile, '--rows-d': rows.desktop, '--gap': gap === undefined ? null : `${Array.isArray(gap) ? gap[0] : gap}px` });
  return `${head}${background(ctx, s, i === 0 && !ctx.inFooter)}<div class="sec-content"><div class="fe" style="${feStyle}">${blocks}</div></div></section>`;
};

// ---------- list (cards) ----------

// In the editor's preview, each card says which item it is, so a click can find it in the page data.
const edItem = (ctx, n) => (ctx.editor ? ` data-ed-item="${n}"` : '');

const ratio = (r) => {
  if (!r || r === 'original') return null;
  const [a, b] = String(r).split(':').map(Number);
  return a && b ? `${a}/${b}` : null;
};

const listItem = (ctx, L, it, n) => {
  const o = L.options;
  const media = o.isMediaEnabled && it.image
    ? `<div class="li-media${ratio(o.mediaAspectRatio) ? ' li-media--ar' : ''}">${img(ctx, it.image, { cls: 'li-img', sizes: `(min-width: 768px) ${Math.round(100 / (o.maxColumns || 1))}vw, 100vw` })}</div>`
    : '';
  const title = o.isTitleEnabled && it.title ? `<h2 class="li-title">${esc(it.title)}</h2>` : '';
  const desc = o.isBodyEnabled && it.description ? `<div class="li-desc">${richText(ctx, it.description)}</div>` : '';
  const btn = o.isButtonEnabled && it.button && it.button.href
    ? `<div class="li-btn">${button(ctx, { ...it.button, variant: 'list', size: 'medium' })}</div>`
    : '';
  const content = title || desc || btn ? `<div class="li-content">${title}${desc}${btn}</div>` : '';
  return `<li class="li${o.isCardEnabled ? ' li--card' : ''}"${edItem(ctx, n)}>${o.contentOrder === 'media-last' ? content + media : media + content}</li>`;
};

// Where a narrowed piece sits inside the card: left, center or right.
const place = (key, p) => {
  if (p === 'left') return { [`--li-${key}-ml`]: '0', [`--li-${key}-mr`]: 'auto' };
  if (p === 'right') return { [`--li-${key}-ml`]: 'auto', [`--li-${key}-mr`]: '0' };
  return {};
};

const listVars = (L) => {
  const o = L.options;
  const fs = L.fontSizes || {};
  return {
    '--pt': L.padding && L.padding.top,
    '--pb': L.padding && L.padding.bottom,
    '--cols': o.maxColumns || L.columns || 1,
    '--gap-c': cssLen(o.spaceBetweenColumns) || cssLen(o.spaceBetweenSlides) || '0px',
    '--gap-r': cssLen(o.spaceBetweenRows) || '0px',
    // Custom sizes use the theme's responsive type formula with the size as its value.
    '--li-title-v': fs.title || null,
    '--li-body-v': fs.body || null,
    '--li-btn-v': fs.button || null,
    '--li-ar': ratio(o.mediaAspectRatio),
    '--li-media-w': cssLen(o.mediaWidth),
    '--li-content-w': cssLen(o.contentWidth),
    '--li-sp-media': cssLen(o.spaceBetweenContentAndMedia),
    '--li-sp-title': cssLen(o.spaceBelowTitle),
    '--li-sp-body': cssLen(o.spaceBelowBody),
    '--li-card-pad': o.cardPaddingTop ? `${cssLen(o.cardPaddingTop)} ${cssLen(o.cardPaddingRight || o.cardPaddingTop)} ${cssLen(o.cardPaddingBottom || o.cardPaddingTop)} ${cssLen(o.cardPaddingLeft || o.cardPaddingTop)}` : null,
    ...place('title', o.titlePlacement),
    ...place('body', o.bodyPlacement),
    ...place('btn', o.buttonPlacement),
    ...place('media', o.mediaAlignment),
    '--li-title-al': o.titleAlignment,
    '--li-body-al': o.bodyAlignment,
    '--li-btn-al': o.buttonAlignment === 'center' ? 'center' : o.buttonAlignment === 'right' ? 'flex-end' : 'flex-start',
    '--li-va': o.cardVerticalAlignment === 'middle' ? 'center' : o.cardVerticalAlignment === 'bottom' ? 'flex-end' : 'flex-start',
  };
};

const listTitle = (ctx, L) => (L.title ? `<div class="list-title"${ctx.editor ? ' data-ed="list-title"' : ''}${L.titleAlign ? ` style="text-align:${esc(L.titleAlign)}"` : ''}>${richText(ctx, L.title)}</div>` : '');

const simpleList = (ctx, s, i) => {
  const L = s.list;
  const head = open(ctx, s, i, 'list', listVars(L), `list--simple lw-${L.options.layoutWidth || 'inset'}`);
  return `${head}${background(ctx, s, i === 0)}<div class="sec-content list-wrap">${listTitle(ctx, L)}<ul class="list-grid">${L.items.map((it, n) => listItem(ctx, L, it, n)).join('')}</ul></div></section>`;
};

// The old site's arrow icons: a long arrow on wide screens, a short one in a solid circle on phones.
const carArrow = (dir, label) => `<button type="button" class="car-${dir}" aria-label="${label}"><span class="car-arrow-bg"></span>`
  + '<svg class="car-ico" viewBox="0 0 44 18" aria-hidden="true"><path d="M9.90649 16.96L2.1221 9.17556L9.9065 1.39116"/><path d="M42.8633 9.18125L3.37868 9.18125"/></svg>'
  + '<svg class="car-ico-m" viewBox="0 0 24 14" aria-hidden="true"><path d="M7.87012 13L2.00021 7L7.87012 1"/><path d="M22.9653 7L3.03948 7" stroke-linecap="square"/></svg></button>';

const carouselList = (ctx, s, i) => {
  const L = s.list;
  const o = L.options;
  const vars = { ...listVars(L), '--peek': o.isShowAdjacentSlides ? 1 : 0, '--nav-off': cssLen(o.navigationOffset) };
  const head = open(ctx, s, i, 'list', vars, `list--carousel lw-${o.layoutWidth || 'inset'}`);
  const arrows = o.navigationControls === 'arrows' && L.items.length > 1
    ? `<div class="car-nav">${carArrow('prev', 'Previous')}${carArrow('next', 'Next')}</div>`
    : '';
  return `${head}${background(ctx, s, i === 0)}<div class="sec-content list-wrap">${listTitle(ctx, L)}<div class="car"${attrs({ 'data-loop': o.isInfiniteEnabled ? 'true' : null, 'data-cols': o.maxColumns || 1 })}><ul class="car-track">${L.items.map((it, n) => listItem(ctx, L, it, n)).join('')}</ul>${arrows}</div></div></section>`;
};

const bannerList = (ctx, s, i) => {
  const L = s.list;
  const o = L.options;
  const vars = {
    ...listVars(L),
    '--slide-min-h': cssLen(o.minSlideHeight) || '100vh',
    '--slide-content-w': cssLen(o.slideContentWidth) || '50%',
    '--slide-pad': o.slideContentPaddingTop ? cssLen(o.slideContentPaddingTop) : '2%',
  };
  const head = open(ctx, s, i, 'list', vars, 'list--banner');
  const slides = L.items
    .map((it, n) => {
      const bgImg = o.isMediaEnabled && it.image ? img(ctx, it.image, { cls: 'bn-img', sizes: '100vw', lazy: n > 0 || i > 0 }) : '';
      const title = o.isTitleEnabled && it.title ? `<h2 class="bn-title">${esc(it.title)}</h2>` : '';
      const desc = o.isBodyEnabled && it.description ? `<div class="bn-desc">${richText(ctx, it.description)}</div>` : '';
      const btn = o.isButtonEnabled && it.button && it.button.href ? `<div class="bn-btn">${button(ctx, { ...it.button, variant: 'banner', size: 'medium' })}</div>` : '';
      return `<li class="bn-slide${n === 0 ? ' is-active' : ''}"${edItem(ctx, n)}><div class="bn-media">${bgImg}<div class="sec-overlay" style="opacity:${(s.background && s.background.overlayOpacity) || 0}"></div></div><div class="bn-content">${title}${desc}${btn}</div></li>`;
    })
    .join('');
  const arrows = o.navigationControls === 'arrows' && L.items.length > 1
    ? '<button type="button" class="bn-prev" aria-label="Previous slide"></button><button type="button" class="bn-next" aria-label="Next slide"></button>'
    : '';
  return `${head}<div class="sec-bg"></div><div class="bn"><ul class="bn-track">${slides}</ul>${arrows}</div></section>`;
};

// ---------- gallery section ----------

// Height as a share of width, from the old site's gallery styles.
const ASPECT = { square: '100%', 'four-three': '75%', 'three-four-vertical': '133.333%', standard: '66.666%', 'standard-vertical': '150%', widescreen: '56.25%' };

const gallerySection = (ctx, s, i) => {
  const g = s.gallery;
  const head = open(ctx, s, i, 'gallery', {
    '--g-cols': g.columns || 3,
    // The old site turns the gutter setting into a share of the screen width (50 is 2.5vw).
    '--g-gap': `${(g.gutter ?? 24) / 20}vw`,
    '--g-pb': ASPECT[g.aspectRatio] || '100%',
  }, `g-${g.width || 'inset'}`);
  const items = g.images
    .map((im, n) => {
      const pic = img(ctx, im, { cls: 'g-img', sizes: `(min-width: 768px) ${Math.round(100 / (g.columns || 3))}vw, 50vw`, lazy: n > 5 });
      const inner = g.lightbox ? `<a class="g-link" href="${esc(url(ctx, im.src))}" data-lightbox>${pic}</a>` : pic;
      return `<li class="g-item"${ctx.editor ? ` data-ed-img="${n}"` : ''}>${inner}</li>`;
    })
    .join('');
  return `${head}<div class="sec-bg"></div><div class="sec-content g-wrap"><ul class="g-grid${g.animation && g.animation !== 'none' ? ' g-anim' : ''}${g.lightbox ? '' : ' g-plain'}"${g.lightbox ? ' data-lightbox-group' : ''}>${items}</ul></div></section>`;
};

export const renderSection = (ctx, s, i) => {
  if (s.type === 'grid') return gridSection(ctx, s, i);
  if (s.type === 'gallery') return gallerySection(ctx, s, i);
  if (s.type === 'list') {
    const layout = s.list.layout;
    if (layout === 'carousel') return carouselList(ctx, s, i);
    if (layout === 'banner-slideshow') return bannerList(ctx, s, i);
    return simpleList(ctx, s, i);
  }
  return '';
};

export const renderSections = (ctx, sections) => {
  ctx.sectionCount = sections.length;
  ctx.prevDivider = 0;
  return sections.map((s, i) => renderSection(ctx, s, i)).join('\n');
};
