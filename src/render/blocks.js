// Block renderers. Every block sits in a grid cell (see sections.js) and is drawn from its JSON.
// The editor will reuse these to show a live preview, so keep them pure: data in, HTML out.

import { esc, attrs, style, url, richText, linkAttrs, img, isExternal } from './util.js';
import { socialIcon } from './icons.js';

const ALIGN = { top: 'flex-start', middle: 'center', bottom: 'flex-end', left: 'flex-start', center: 'center', right: 'flex-end' };

// Where a block sits on the 24-column (desktop) and 8-column (mobile) grids.
export const blockPlacement = (layout) => {
  const out = {};
  for (const [bp, key] of [['desktop', 'd'], ['mobile', 'm']]) {
    const l = layout[bp];
    if (!l) continue;
    out[`--${key}-area`] = `${l.row[0]}/${l.col[0]}/${l.row[1]}/${l.col[1]}`;
    out[`--${key}-z`] = l.z ?? 0;
    if (l.valign) out[`--${key}-va`] = ALIGN[l.valign];
    if (l.halign) out[`--${key}-ha`] = ALIGN[l.halign];
  }
  return out;
};

// ---------- text ----------

// A line marked class="fit" is scaled to the block's width, like Squarespace's scaled text.
// The build wraps it; site.js sets the font size.
const fitWrap = (html) =>
  html.replace(/<(h[1-4]|p)\b([^>]*?)\sclass="([^"]*)"([^>]*)>([\s\S]*?)<\/\1>/g, (m, tag, a1, cls, a2, inner) => {
    const rest = cls.split(/\s+/).filter((c) => c && c !== 'fit');
    if (rest.length === cls.split(/\s+/).filter(Boolean).length) return m;
    const c = rest.length ? ` class="${rest.join(' ')}"` : '';
    return `<div class="fit"><span class="fit-in"><${tag}${a1}${c}${a2}>${inner}</${tag}></span></div>`;
  });

const text = (ctx, b) => `<div class="txt">${fitWrap(richText(ctx, b.html))}</div>`;

// ---------- image ----------

const image = (ctx, b) => {
  const l = b.layout.desktop || {};
  const pos = b.fit === 'contain' ? `${l.halign === 'left' ? 'left' : l.halign === 'right' ? 'right' : 'center'} ${l.valign === 'top' ? 'top' : l.valign === 'bottom' ? 'bottom' : 'center'}` : null;
  const cols = l.col ? l.col[1] - l.col[0] : 24;
  const sizes = `(min-width: 768px) ${Math.min(100, Math.round((cols / 24) * 100))}vw, 100vw`;
  const pic = img(ctx, b.image, { cls: `img img--${b.fit || 'cover'}`, sizes, position: pos });
  if (b.link && b.link.href) return `<a class="img-link"${attrs(linkAttrs(ctx, b.link.href, b.link.newWindow))}>${pic}</a>`;
  return pic;
};

// ---------- button ----------

export const button = (ctx, { text: label, href, newWindow, variant = 'primary', size = 'medium', stretch, cls = '' }) =>
  `<a class="btn btn--${variant} btn--${size}${stretch ? ' btn--stretch' : ''}${cls ? ` ${cls}` : ''}"${attrs(linkAttrs(ctx, href, newWindow))}>${esc(label)}</a>`;

const buttonBlock = (ctx, b) =>
  `<div class="btn-wrap" style="${style({ 'justify-content': ALIGN[b.align] || 'flex-start' })}">${button(ctx, b)}</div>`;

// ---------- form ----------
// Forms post to Web3Forms (free tier). A form uses the access key in site.json forms.accessKey (the
// "Kardia Church" form in Web3Forms), unless it names another one with "inbox", which is looked up
// in forms.inboxes (the homepage newsletter form uses "Newsletter"). Which address receives each
// form's messages is set in the Web3Forms dashboard, so addresses never appear in the site, only
// keys. Until a key is set the form shows its fields but tells the visitor to email the church.

const field = (f, i) => {
  const id = `f-${i}-${f.id.replace(/[^a-z0-9-]/gi, '').slice(0, 40)}`;
  const req = f.required ? ' required' : '';
  const reqNote = f.required ? '<span class="req">(required)</span>' : '';
  if (f.type === 'name') {
    const parts = (f.parts || [{ key: 'first', label: 'First Name' }, { key: 'last', label: 'Last Name' }])
      .map((p) => `<div class="fld-part"><label class="cap" for="${id}-${p.key}">${esc(p.label)}${reqNote}</label><input id="${id}-${p.key}" name="${esc(`${f.label} (${p.label})`)}" type="text" autocomplete="${p.key === 'first' ? 'given-name' : 'family-name'}"${req}></div>`)
      .join('');
    return `<fieldset class="fld fld--name"><legend class="lbl">${esc(f.label)}</legend><div class="fld-parts">${parts}</div></fieldset>`;
  }
  const label = `<label class="lbl" for="${id}">${esc(f.label)}${reqNote}</label>`;
  if (f.type === 'textarea') return `<div class="fld">${label}<textarea id="${id}" name="${esc(f.label)}"${req}></textarea></div>`;
  const type = f.type === 'email' ? 'email' : f.type === 'phone' ? 'tel' : 'text';
  const ac = f.type === 'email' ? 'email' : f.type === 'phone' ? 'tel' : 'on';
  // Web3Forms uses the field named exactly "email" as the reply-to address, so Reply goes to the visitor.
  const name = f.type === 'email' ? 'email' : f.label;
  return `<div class="fld">${label}<input id="${id}" name="${esc(name)}" type="${type}" autocomplete="${ac}"${req}></div>`;
};

// Squarespace named most forms "New Form 2 2 4" and so on; those names mean nothing in an inbox,
// so the email subject uses the page title for them.
// The first line of every message says which form it came from, for example "Inquiry through
// Children's Ministry form", so whoever reads the email knows where it was sent. The form's
// "department" names it; without one, the page title does.
const formSource = (f, page) => `Inquiry through ${f.department || page.title} form`;

const formTitle = (f, page) => (!f.name || /^new form\b/i.test(f.name) ? `${page.title} page` : `${f.name} (${page.title} page)`);

const form = (ctx, b) => {
  const f = b.form;
  const forms = ctx.site.forms || {};
  const key = (f.inbox && forms.inboxes?.[f.inbox]) || forms.accessKey;
  const fields = f.fields.filter((x) => x.label && x.type !== 'honeypot').map(field).join('');
  return `<form class="form" method="post" action="https://api.web3forms.com/submit"${attrs({ 'data-ready': key ? 'true' : null })}>
<input type="hidden" name="access_key" value="${esc(key || '')}">
<input type="hidden" name="subject" value="${esc(`Website form: ${formTitle(f, ctx.page)}`)}">
<input type="hidden" name="from_name" value="${esc(ctx.site.shortName || ctx.site.name)} website">
<input type="checkbox" name="botcheck" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
<input type="hidden" name="Form" value="${esc(formSource(f, ctx.page))}">
${f.heading ? `<h3 class="form-h">${esc(f.heading)}</h3>` : ''}${f.description ? `<div class="form-desc">${f.description}</div>` : ''}
<div class="flds">${fields}</div>
<button class="btn btn--primary btn--medium form-submit" type="submit">${esc(f.submitLabel || 'Submit')}</button>
<div class="form-msg" role="status" hidden data-success="${esc(String(f.successMessage || 'Thank you!').replace(/<[^>]+>/g, ''))}"></div>
</form>`;
};

// ---------- scrolling text band ----------

const marquee = (ctx, b) => {
  const fs = b.fontSize || 3.4;
  return `<div class="marquee"${attrs({
    'data-items': JSON.stringify(b.items || []),
    'data-speed': b.speed ?? 1,
    'data-dir': b.direction || 'left',
    'data-freq': b.waveFrequency ?? 4,
    'data-amp': b.waveIntensity ?? 0,
    'data-pause': b.pauseOnHover ? 'true' : null,
    'data-gap': b.itemGap ?? 0.5,
    style: `--mq-v:${fs}`,
  })}><span class="sr-only">${esc((b.items || []).join(' '))}</span></div>`;
};

// ---------- Instagram ----------
// Squarespace drew this from a connected account. Here build.mjs reads the Behold.so feed named in
// site.json (instagram.feedUrl) and passes the posts in as ctx.instagram. Without posts, the block
// is a plain link to the profile.

const instagram = (ctx, b) => {
  const handle = b.handle || 'kardiachurch';
  const posts = (ctx.instagram || []).slice(0, 6);
  if (!posts.length) {
    return `<div class="ig is-empty"><a class="ig-fallback" href="https://www.instagram.com/${esc(handle)}/" target="_blank" rel="noopener">@${esc(handle)} on Instagram</a></div>`;
  }
  // Six squares in a row (two on phones); a video gets the old site's play button.
  const sizes = '(max-width: 767px) 50vw, 17vw';
  return `<div class="ig">${posts.map((p) => `<a${attrs({ class: p.video ? 'ig-post is-video' : 'ig-post', href: p.href, target: '_blank', rel: 'noopener' })}><img${attrs({ src: p.src, srcset: p.srcset || null, sizes: p.srcset ? sizes : null, alt: p.alt, loading: 'lazy', decoding: 'async' })}></a>`).join('')}</div>`;
};

// ---------- social links ----------

const social = (ctx) =>
  `<ul class="social">${(ctx.site.social || [])
    .map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener" aria-label="${esc(s.label || s.network)}">${socialIcon(s.network)}</a></li>`)
    .join('')}</ul>`;

// ---------- gallery block (slideshow with thumbnails) ----------

// A tall, thin chevron like the old slideshow's arrows.
const CHEVRON = '<svg viewBox="0 0 12 24" aria-hidden="true"><path d="M11 1 1 12l10 11" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';

const galleryBlock = (ctx, b) => {
  const imgs = b.images || [];
  const slides = imgs
    .map((im, i) => {
      // Only the first photo loads with the page; site.js loads the others as the slideshow reaches them.
      let pic = img(ctx, im, { cls: 'gs-img', sizes: '100vw', lazy: false });
      if (i > 0) pic = pic.replace(' src="', ' data-src="').replace(' srcset="', ' data-srcset="');
      return `<figure class="gs-slide${i === 0 ? ' is-active' : ''}"${ctx.editor ? ` data-ed-img="${i}"` : ''}>${pic}</figure>`;
    })
    .join('');
  const thumbs = b.thumbnails
    ? `<div class="gs-thumbs" style="--th:${b.thumbnailHeight || 80}px">${imgs
        .map((im, i) => `<button type="button" class="gs-thumb${i === 0 ? ' is-active' : ''}" aria-label="Show photo ${i + 1}"><img src="${esc(url(ctx, im.src.replace(/^\/media\//, '/media/w300/')))}" alt="" loading="lazy" decoding="async"></button>`)
        .join('')}</div>`
    : '';
  const controls = b.controls
    ? `<button type="button" class="gs-prev" aria-label="Previous photo">${CHEVRON}</button><button type="button" class="gs-next" aria-label="Next photo">${CHEVRON}</button>`
    : '';
  // The stage takes the first photo's shape, as on the old site, and can make its grid rows taller.
  const first = imgs[0];
  const shape = first && first.width && first.height ? ` style="aspect-ratio:${first.width} / ${first.height}"` : '';
  return `<div class="gs"${attrs({ 'data-autoplay': b.autoplay ? (b.autoplaySeconds || 3) : null })}><div class="gs-stage"${shape}>${slides}${controls}</div>${thumbs}</div>`;
};

const RENDER = { text, image, button: buttonBlock, form, marquee, instagram, social, gallery: galleryBlock };

export const renderBlock = (ctx, b) => {
  const fn = RENDER[b.type];
  if (!fn) return '';
  const st = style(blockPlacement(b.layout));
  return `<div class="fe-block fe-${b.type}" data-id="${esc(b.id)}" style="${st}"><div class="blk">${fn(ctx, b)}</div></div>`;
};

export { isExternal };
