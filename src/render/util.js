// Small helpers shared by the build and (later) the editor's live preview.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

// Build an attribute string from an object, skipping null/false values.
export const attrs = (o) =>
  Object.entries(o)
    .filter(([, v]) => v !== null && v !== undefined && v !== false && v !== '')
    .map(([k, v]) => (v === true ? ` ${k}` : ` ${k}="${esc(v)}"`))
    .join('');

// Style string from an object of CSS properties / custom properties.
export const style = (o) =>
  Object.entries(o)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => `${k}:${v}`)
    .join(';');

export const isExternal = (href) => /^(https?:)?\/\//i.test(href || '') || /^(mailto|tel):/i.test(href || '');

// Site-relative URLs get the base path (e.g. "/website/" on the GitHub preview, "/" on kardiachurch.org).
export const url = (ctx, href) => {
  if (!href) return href;
  if (isExternal(href) || href.startsWith('#')) return href;
  if (href === '/home') href = '/';
  return ctx.base.replace(/\/$/, '') + (href.startsWith('/') ? href : `/${href}`);
};

// Rewrite internal links inside stored rich text.
// Imported rich text is already escaped HTML; only site links get the base path.
export const richText = (ctx, html) =>
  String(html || '').replace(/href="(\/[^"]*)"/g, (m, h) => `href="${url(ctx, h)}"`);

export const linkAttrs = (ctx, href, newWindow) => {
  const out = { href: url(ctx, href) };
  if (newWindow) Object.assign(out, { target: '_blank', rel: 'noopener' });
  return out;
};

// Responsive image: 1000px copy for small screens and grids, full size (max 2500px) otherwise.
export const img = (ctx, image, { cls, sizes = '100vw', lazy = true, fit, position, extra = {} } = {}) => {
  if (!image || !image.src) return '';
  const full = url(ctx, image.src);
  const small = url(ctx, image.src.replace(/^\/media\//, '/media/w1000/'));
  const big = image.width && image.width > 1000;
  const pos = position || (image.focal ? `${(image.focal[0] * 100).toFixed(2)}% ${(image.focal[1] * 100).toFixed(2)}%` : null);
  return `<img${attrs({
    class: cls,
    src: big ? small : full,
    srcset: big ? `${small} 1000w, ${full} ${image.width}w` : null,
    sizes: big ? sizes : null,
    alt: image.alt || '',
    width: image.width,
    height: image.height,
    loading: lazy ? 'lazy' : null,
    decoding: 'async',
    style: style({ 'object-fit': fit, 'object-position': pos }) || null,
    ...extra,
  })}>`;
};

export const cssLen = (v) => (v && typeof v === 'object' ? `${v.value}${v.unit}` : v);
