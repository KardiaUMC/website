// The page shell: <head> (SEO, social cards, structured data), header with menu, footer.

import { esc, attrs, url, img, isExternal } from './util.js';
import { renderSections, renderSection } from './sections.js';
import { button } from './blocks.js';

const abs = (ctx, path) => (isExternal(path) ? path : `${ctx.origin}${url(ctx, path)}`);

// The editor's live preview loads the stylesheet, script and font from the editor itself.
const asset = (ctx, path) => (ctx.assetBase ? `${ctx.assetBase.replace(/\/$/, '')}${path}` : url(ctx, path));

// The canonical address always points at the real domain, even on the preview copy.
const canonical = (ctx, page) => `${ctx.site.url}${page.path === '/' ? '/' : page.path}`;

const structuredData = (ctx) => {
  const s = ctx.site;
  const c = s.contact;
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Church',
    name: s.name,
    url: `${s.url}/`,
    logo: abs(ctx, s.header.logo.src),
    image: s.seoImage ? abs(ctx, s.seoImage) : undefined,
    telephone: c.phone,
    email: c.email,
    address: { '@type': 'PostalAddress', streetAddress: c.street, addressLocality: c.city, addressRegion: c.region, postalCode: c.postalCode, addressCountry: c.country },
    sameAs: (s.social || []).filter((x) => x.network !== 'maps').map((x) => x.url),
    event: (s.services || []).map((sv) => ({
      '@type': 'Event',
      name: sv.name,
      eventSchedule: { '@type': 'Schedule', byDay: `https://schema.org/${sv.day}`, startTime: sv.start, endTime: sv.end, repeatFrequency: 'P1W', scheduleTimezone: 'America/Los_Angeles' },
      location: { '@type': 'Place', name: s.name, address: `${c.street}, ${c.city}, ${c.region} ${c.postalCode}` },
    })),
  };
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
};

const head = (ctx, page) => {
  const s = ctx.site;
  const title = (page.seo && page.seo.title) || `${page.title} | ${s.titleSuffix}`;
  const desc = page.seo && page.seo.description;
  const image = (page.seo && page.seo.image) || s.seoImage;
  const ga = !ctx.preview && s.analytics && s.analytics.ga4;
  const v = ctx.assetVersion;
  return `<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
${desc ? `<meta name="description" content="${esc(desc)}">\n` : ''}<link rel="canonical" href="${esc(canonical(ctx, page))}">
${ctx.preview ? '<meta name="robots" content="noindex, nofollow">\n' : ''}<meta property="og:site_name" content="${esc(s.name)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:url" content="${esc(canonical(ctx, page))}">
<meta property="og:type" content="website">
${desc ? `<meta property="og:description" content="${esc(desc)}">\n` : ''}${image ? `<meta property="og:image" content="${esc(abs(ctx, image))}">\n<meta name="twitter:card" content="summary_large_image">\n` : ''}<meta name="twitter:title" content="${esc(title)}">
${desc ? `<meta name="twitter:description" content="${esc(desc)}">\n` : ''}${s.favicon ? `<link rel="icon" href="${esc(url(ctx, s.favicon))}">\n` : ''}${ctx.editor ? "<script>document.documentElement.classList.add('js')</script>" : `<script>(function(d){var c=d.documentElement.classList;c.add('js');if('IntersectionObserver' in window&&!matchMedia('(prefers-reduced-motion: reduce)').matches)c.add('anim');setTimeout(function(){if(!c.contains('js-ready')){c.remove('js');c.remove('anim')}},4000)})(document)</script>`}
<link rel="preload" href="${asset(ctx, '/assets/fonts/dm-sans-latin.woff2')}" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${asset(ctx, `/assets/site.css?v=${v}`)}">
<script src="${asset(ctx, `/assets/site.js?v=${v}`)}" defer></script>
${page.slug === 'home' ? structuredData(ctx) : ''}
${ga ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${esc(ga)}"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${esc(ga)}');</script>` : ''}
</head>`;
};

const isActive = (ctx, href) => href && !isExternal(href) && (href === ctx.page.path || (href === '/' && ctx.page.slug === 'home'));

const navLink = (ctx, item, cls) =>
  `<a${attrs({ class: `${cls}${isActive(ctx, item.href) ? ' is-active' : ''}`, href: url(ctx, item.href), target: item.newWindow ? '_blank' : null, rel: item.newWindow ? 'noopener' : null, 'aria-current': isActive(ctx, item.href) ? 'page' : null })}>${esc(item.title)}</a>`;

const desktopNav = (ctx, menu) =>
  menu
    .map((item) => {
      if (!item.items) return `<li class="nav-item">${navLink(ctx, item, 'nav-link')}</li>`;
      const active = item.items.some((x) => isActive(ctx, x.href));
      return `<li class="nav-item nav-folder${active ? ' is-active' : ''}"><button type="button" class="nav-link nav-folder-title" aria-expanded="false">${esc(item.title)}</button><ul class="nav-folder-list">${item.items
        .map((x) => `<li>${navLink(ctx, x, 'nav-folder-link')}</li>`)
        .join('')}</ul></li>`;
    })
    .join('');

// A thin chevron centered in a 1em box, like the old menu's folder arrow.
const ARROW = '<svg class="menu-arrow" viewBox="0 0 33 33" aria-hidden="true"><path d="M11 6l11 10.5L11 27" fill="none" stroke="currentColor"/></svg>';

const mobileMenu = (ctx, menu, cta) => {
  const folders = [];
  const root = menu
    .map((item, i) => {
      if (!item.items) return `<li>${navLink(ctx, item, 'menu-link')}</li>`;
      const id = `menu-folder-${i}`;
      folders.push(`<ul class="menu-panel menu-sub" id="${id}" hidden><li><button type="button" class="menu-link menu-back" data-back>${ARROW}<span>Back</span></button></li>${item.items
        .map((x) => `<li>${navLink(ctx, x, 'menu-link')}</li>`)
        .join('')}</ul>`);
      return `<li><button type="button" class="menu-link" data-folder="${id}"><span>${esc(item.title)}</span>${ARROW}</button></li>`;
    })
    .join('');
  return `<div class="menu" id="site-menu" data-theme="${esc(ctx.site.header.menuTheme || 'dark')}" hidden>
<nav class="menu-nav" aria-label="Main"><ul class="menu-panel menu-root">${root}</ul>${folders.join('')}</nav>
${cta ? `<div class="menu-cta">${button(ctx, { ...cta, variant: 'header', size: 'large' })}</div>` : ''}
</div>`;
};

const header = (ctx) => {
  const h = ctx.site.header;
  const logo = img(ctx, h.logo, { cls: 'logo-img', lazy: false, sizes: '420px', extra: { fetchpriority: 'high' } });
  const theme = ctx.page.sections[0] ? ctx.page.sections[0].theme || 'white' : 'white';
  const cta = h.cta ? button(ctx, { ...h.cta, variant: 'header', size: 'medium' }) : '';
  return `<header class="hdr" data-theme="${esc(theme)}">
<a class="skip" href="#main">Skip to content</a>
<div class="hdr-inner">
<a class="logo" href="${url(ctx, '/')}" aria-label="${esc(ctx.site.name)}, home">${logo}</a>
<nav class="nav" aria-label="Main"><ul class="nav-list">${desktopNav(ctx, h.menu)}</ul></nav>
${cta ? `<div class="hdr-cta">${cta}</div>` : ''}
<button type="button" class="burger" aria-controls="site-menu" aria-expanded="false"><span class="sr-only">Open menu</span><span class="burger-box"><span></span><span></span></span></button>
</div>
${mobileMenu(ctx, h.menu, h.cta)}
</header>`;
};

const footer = (ctx) => {
  const secs = (ctx.site.footer && ctx.site.footer.sections) || [];
  // Footer sections sit under the page's last divider (z-index 0) and continue its background offset.
  const fctx = { ...ctx, inFooter: true };
  return `<footer class="ftr">${secs.map((s, i) => { fctx.sectionCount = i; return renderSection(fctx, s, i); }).join('')}</footer>`;
};

export const renderPage = (ctx, page) => {
  ctx.page = page;
  const main = renderSections(ctx, page.sections);
  const foot = footer(ctx);
  return `<!DOCTYPE html>
<html lang="${esc(ctx.site.language || 'en-US')}">
${head(ctx, page)}
<body class="page-${esc(page.slug)}">
${header(ctx)}
<main id="main">
${main}
</main>
${foot}
</body>
</html>
`;
};
