// CSS generated from content/site.json: palette, section themes and the type scale.
// Shared by build.mjs and the editor's live preview, so both draw pages with the same styles.

const lineHeight = (v) => `${(1.27 * (1 + (1 - v) / 25)).toFixed(4)}em`;
const fsMobile = (v) => `calc((${v} - 1) * .012 * min(100vh, 900px) + 1rem)`;
const fsDesktop = (v) => `min(calc((${v} - 1) * 1.2vw + 1rem), max(calc((${v} - 1) * .012 * 1800px + 1rem), calc(${v} * 1rem)))`;

export const generatedCss = (site) => {
  const t = site.typography;
  const sizes = { ...t.sizes };
  const btn = { 'btn-primary': t.buttons.primary, 'btn-secondary': t.buttons.secondary, 'btn-tertiary': t.buttons.tertiary };
  const all = { ...sizes, ...btn };
  const vars = (fn) => Object.entries(all).map(([k, v]) => `--fs-${k}: ${fn(v)};`).join('\n  ');
  const lh = ['h1', 'h2', 'h3', 'h4'].map((h) => `--lh-${h}: ${lineHeight(sizes[h])};`).join(' ');
  const palette = Object.entries(site.colors).map(([k, v]) => `--${k}: ${v};`).join(' ');
  const themes = Object.entries(site.themes)
    .map(([name, v]) => `[data-theme="${name}"] {\n  ${Object.entries(v).map(([k, x]) => `${k}: ${x};`).join('\n  ')}\n}`)
    .join('\n');
  const root = Object.entries(site.themes.white).map(([k, x]) => `${k}: ${x};`).join(' ');
  return `/* generated from content/site.json by build.mjs */
:root { ${palette} }
:root { ${root} }
:root {
  ${vars(fsMobile)}
  ${lh}
}
@media screen and (min-width: 768px), screen and (orientation: landscape) {
  :root {
  ${vars(fsDesktop)}
  }
}
${themes}
`;
};
