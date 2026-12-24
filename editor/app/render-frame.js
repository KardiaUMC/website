// Draws a page with the website's own render code, for the editor's frame and the full-size preview.

import { renderPage } from '../render/page.js';
import { renderBlock } from '../render/blocks.js';
import { generatedCss } from '../render/css.js';
import { VERSION } from './version.js';

let siteCss = null;

export const loadSiteCss = async () => {
  if (siteCss === null) {
    const res = await fetch(`/frame/site.css?v=${VERSION}`);
    if (!res.ok) throw new Error('The site styles could not be loaded.');
    siteCss = (await res.text()).replaceAll('url(fonts/', 'url(/frame/assets/fonts/');
  }
  return siteCss;
};

// Photos and site links go through /preview-media/, so photos waiting to be published show too.
export const renderCtx = (site, editor) => ({
  base: '/preview-media/',
  origin: location.origin,
  preview: true,
  editor,
  site,
  assetVersion: VERSION,
  assetBase: '/frame',
});

// The page as one HTML document. The stylesheet goes inline because its colors and type sizes
// come from the site settings, which the editor reads from GitHub.
export const pageHtml = (site, page, { editor = false, head = '' } = {}) => {
  const html = renderPage(renderCtx(site, editor), structuredClone(page));
  const css = generatedCss(site) + siteCss;
  const ready = `<script src="/app/frame-ready.js?v=${VERSION}" defer></script>`;
  return html
    .replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${css}</style>`)
    .replace('</head>', () => `${head}${ready}</head>`);
};

export const blockHtml = (site, page, block) => {
  const ctx = renderCtx(site, true);
  ctx.page = page;
  return renderBlock(ctx, block);
};
