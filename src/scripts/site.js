// Kardia Church site script: scaled text, highlights, section dividers, scrolling text band,
// menus, slideshows, lightbox and forms. No libraries.
(() => {
  'use strict';

  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const SVG = 'http://www.w3.org/2000/svg';
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const r2 = (n) => Math.round(n * 100) / 100;

  // ---------- scaled ("fit") text ----------
  const fitText = () => {
    for (const box of $$('.fit')) {
      const span = box.firstElementChild;
      const w = box.clientWidth;
      if (!w) continue;
      // Measure a hidden copy taken out of the page flow. Growing the line itself to 100px for a
      // moment stretched the grid on phones, the page got shorter, and the browser moved the
      // scroll position up to fit.
      const probe = span.cloneNode(true);
      probe.setAttribute('aria-hidden', 'true');
      probe.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;font-size:100px';
      box.appendChild(probe);
      const natural = probe.getBoundingClientRect().width;
      probe.remove();
      if (natural) span.style.fontSize = `${Math.floor((100 * w) / natural * 10) / 10}px`;
      span.classList.add('is-fit');
    }
  };

  // ---------- text highlights ----------
  // Same shapes as the old site: straight underline, hand-drawn curve, circle. One shape per line of text.
  const shapePath = (shape, w, h) => {
    if (shape === 'underline') return `M0,${r2(h * 0.9)} L${r2(w)},${r2(h * 0.9)}`;
    if (shape === 'circle') {
      // The circle reaches past the text by up to 10px at the sides and 5px above and below.
      const ex = Math.min(w * 0.2, 10);
      const ey = Math.min(h * 0.25, 5);
      const X = (f) => r2(-ex + (w + ex * 2) * f);
      const Y = (f) => r2(-ey + (h + ey * 2) * f);
      return `M${X(0.35)},${Y(0.95)} C ${X(0.554)},${Y(0.994)} ${X(1)},${Y(0.94)} ${X(1)},${Y(0.52)} C ${X(1)},${Y(0.165)} ${X(0.706)},0 ${X(0.496)},0 S ${X(0.01)},${Y(0.165)} ${X(0.01)},${Y(0.508)} S ${X(0.241)},${Y(1.039)} ${X(0.74)},${Y(0.994)}`;
    }
    // underlineCurve
    return `M 0,${r2(h * 0.99)} c ${r2(w / 8)},${r2(-h * 0.0275)} ${r2(w / 4)},${r2(-h * 0.085)} ${r2(w / 2)},${r2(-h * 0.11)} c ${r2(w / 4)},${r2(-h * 0.025)} ${r2(w * 0.38)},0 ${r2(w / 2)},${r2(h * 0.01)} c ${r2(w * 0.024)},${r2(h * 0.002)} ${r2(-w * 0.019)},${r2(h * 0.0285)} ${r2(-w * 0.02)},${r2(h * 0.03)}`;
  };

  // One box per line of a highlighted phrase, worked out the way the old site did. The browser can
  // split a line into several pieces (a space left hanging at the end of a line is a piece of its
  // own), so the pieces on one line are joined, and a space hanging at the end is left out. Drawing
  // each piece by itself put a tiny extra shape at the end of every line.
  const lineBoxes = (el) => {
    const texts = [];
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) texts.push(n);
    if (!texts.length) return [];
    const box = (r) => ({ x: r.x, y: r.y, right: r.right, width: Math.max(0, Math.round(r.width)), height: Math.max(0, Math.round(r.height)) });
    const range = document.createRange();
    const spaces = [];
    for (const t of texts) {
      for (const m of t.textContent.matchAll(/ /g)) {
        range.setStart(t, m.index);
        range.setEnd(t, m.index + 1);
        spaces.push(box(range.getBoundingClientRect()));
      }
    }
    range.setStart(texts[0], 0);
    const last = texts[texts.length - 1];
    range.setEnd(last, last.length);
    const rows = [];
    for (const r of Array.from(range.getClientRects(), box)) {
      let row = rows[rows.length - 1];
      if (!row || (row.y !== r.y && (row.y < r.y || row.y + row.height > r.y + r.height) && Math.abs(row.endX - r.x) > 1)) {
        row = { x: r.x, endX: r.x, y: r.y, width: 0, height: r.height };
        rows.push(row);
      }
      row.endX = Math.max(row.endX, r.right);
      row.width = Math.max(0, row.endX - row.x);
    }
    rows.sort((a, b) => b.width - a.width).sort((a, b) => b.y - a.y);
    const out = [];
    for (const row of rows) {
      const prev = out[out.length - 1];
      if (prev && row.y === prev.y && (row.x === prev.x || row.endX === prev.endX)) continue;
      const space = spaces.find((s) => s.right === row.endX && s.y === row.y);
      if (space) row.width -= space.width;
      out.push(row);
    }
    return out.reverse().filter((row) => row.width >= 1);
  };

  // A highlighted phrase draws once, when all of it is on screen, and then stays drawn, as on the
  // old site. The shapes are rebuilt when the layout changes (fonts arriving, a wider window), but
  // a phrase that has been drawn is not drawn again.
  const canDraw = 'IntersectionObserver' in window && !reduceMotion;
  const drawn = new WeakSet();
  const highlights = () => {
    $$('.hl-layer').forEach((l) => l.remove());
    for (const el of $$('.hl[data-highlight]')) {
      let opt;
      try { opt = JSON.parse(el.dataset.highlight); } catch { continue; }
      const animate = opt.animate && canDraw && !drawn.has(el);
      const paths = [];
      const host = el.closest('.blk') || el.parentElement;
      const hostRect = host.getBoundingClientRect();
      let layer = host.querySelector(`:scope > .hl-layer${opt.front ? '.is-front' : ':not(.is-front)'}`);
      if (!layer) {
        layer = document.createElement('div');
        layer.className = `hl-layer${opt.front ? ' is-front' : ''}`;
        layer.setAttribute('aria-hidden', 'true');
        host.appendChild(layer);
      }
      const fs = Math.floor(parseFloat(getComputedStyle(el).fontSize));
      // As on the old site, each box grows by a quarter of the font size less the line thickness,
      // half on each side (with the usual 0.1em line, 0.15em in all).
      const t = /^([\d.]+)(px|em)?$/.exec(String(opt.thickness || '0.1em').trim());
      let thick = fs * 0.1;
      if (t) thick = t[2] === 'px' ? parseFloat(t[1]) : fs * parseFloat(t[1]);
      const pad = thick - fs * 0.25;
      for (const r of lineBoxes(el)) {
        const x = Math.round(r.x - hostRect.x + pad * 0.5);
        const w = Math.round(r.width - pad);
        const h = Math.round(r.height);
        const node = document.createElement('div');
        node.className = 'hl-shape';
        node.style.cssText = `font-size:${fs}px;left:${x}px;top:${Math.round(r.y - hostRect.y)}px;width:${w}px;height:${h}px;${opt.color ? `--hl-color:${opt.color};` : ''}`;
        const svg = document.createElementNS(SVG, 'svg');
        const path = document.createElementNS(SVG, 'path');
        path.setAttribute('d', shapePath(opt.shape, w, h));
        if (opt.thickness) path.style.strokeWidth = opt.thickness;
        svg.appendChild(path);
        node.appendChild(svg);
        layer.appendChild(node);
        if (animate) {
          const len = Math.ceil(path.getTotalLength());
          path.style.strokeDasharray = `${len}`;
          path.style.strokeDashoffset = `${len}`;
          paths.push(path);
        }
      }
      if (animate) {
        el.hlPaths = paths;
        el.hlDuration = opt.duration || 0.5;
        drawObserver.observe(el);
      }
    }
  };

  // Every line of a phrase draws at the same time, fast at first and slowing at the end.
  const drawPhrase = (el) => {
    drawn.add(el);
    drawObserver.unobserve(el);
    for (const p of el.hlPaths || []) {
      p.style.transition = `stroke-dashoffset ${el.hlDuration}s cubic-bezier(0.25, 0.46, 0.45, 0.94)`;
      requestAnimationFrame(() => { p.style.strokeDashoffset = '0'; });
    }
  };
  // Starts when the whole phrase is in view (or half the screen of a phrase taller than that).
  const drawObserver = canDraw
    ? new IntersectionObserver((entries) => {
      for (const e of entries) {
        const vh = e.rootBounds ? e.rootBounds.height : window.innerHeight;
        if (e.intersectionRatio >= 0.99 || e.intersectionRect.height >= vh / 2) drawPhrase(e.target);
      }
    }, { threshold: [0, 0.25, 0.5, 0.75, 0.99, 1] })
    : null;

  // ---------- section dividers (wavy / rounded edges with an optional stroke) ----------
  const wavePath = (d, W, H, D, flip) => {
    const t = d.t || 0;
    if (d.type === 'none' || !D) return { clip: null, stroke: `M0,${H} L${W},${H}` };
    const P = (d.w / 100) * window.innerWidth + t;
    const top = H - D;
    let x0 = -(d.offset || 0) / 2 - P - t / 2;
    const n = Math.ceil((W - x0) / P) + 1;
    let seg = '';
    let y0;
    if (d.type === 'rounded') {
      const down = d.flipY ? -D : D;
      y0 = d.flipY ? H : top;
      for (let i = 0; i < n; i++) seg += ` c0,0 ${r2(P / 4 * flip)},${r2(down)} ${r2(P / 2 * flip)},${r2(down)} s${r2(P / 2 * flip)},${r2(-down)} ${r2(P / 2 * flip)},${r2(-down)}`;
    } else {
      const A = 0.6315 * D;
      const h = P / 2;
      y0 = H - D / 2;
      for (let i = 0; i < n; i++) seg += ` c${r2(h / 2 * flip)},${r2(-A)} ${r2(h / 2 * flip)},${r2(-A)} ${r2(h * flip)},0 s${r2(h / 2 * flip)},${r2(A)} ${r2(h * flip)},0`;
    }
    if (flip < 0) x0 = W - x0;
    const start = `M${r2(x0)},${r2(y0)}`;
    const endX = x0 + flip * n * P;
    // keep everything above the wave
    return { clip: `${start}${seg} L${r2(endX)},-1 L${r2(x0)},-1 Z`, stroke: `${start}${seg}` };
  };

  const dividers = () => {
    for (const sec of $$('.sec[data-div]')) {
      let d;
      try { d = JSON.parse(sec.dataset.div); } catch { continue; }
      const bg = sec.querySelector(':scope > .sec-bg');
      const W = sec.clientWidth;
      const prev = -parseFloat(getComputedStyle(bg).top) || 0;
      const H = sec.offsetHeight + prev;
      const D = d.h ? parseFloat(getComputedStyle(sec).paddingBottom) : 0;
      const p = wavePath(d, W, H, D, d.flipX ? -1 : 1);
      if (bg) bg.style.clipPath = p.clip ? `path('${p.clip}')` : '';
      let svg = sec.querySelector(':scope > .sec-stroke');
      if (!d.stroke) { if (svg) svg.remove(); continue; }
      if (!svg) {
        svg = document.createElementNS(SVG, 'svg');
        svg.setAttribute('class', 'sec-stroke');
        svg.setAttribute('aria-hidden', 'true');
        svg.appendChild(document.createElementNS(SVG, 'path'));
        sec.appendChild(svg);
      }
      svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      svg.setAttribute('preserveAspectRatio', 'none');
      const path = svg.firstChild;
      path.setAttribute('d', p.stroke);
      path.style.stroke = d.color;
      path.style.strokeWidth = `${d.t}px`;
      path.style.strokeLinecap = d.cap;
      path.style.strokeDasharray = d.stroke === 'dashed' ? `${d.dash}px ${d.gap + (d.cap === 'butt' ? 0 : d.t)}px` : 'none';
    }
  };

  // ---------- scrolling text band ----------
  const marquees = [];
  const buildMarquee = (el) => {
    const items = JSON.parse(el.dataset.items || '[]');
    if (!items.length) return;
    const fs = parseFloat(getComputedStyle(el).fontSize);
    const amp = parseFloat(el.dataset.amp) || 0;
    const half = 2200 / (parseFloat(el.dataset.freq) || 4);
    const W = el.clientWidth;
    const H = Math.round(fs / 0.7125 + amp);
    const low = (H - amp) / 2 + 0.2275 * fs;
    const shift = 0.1 * (H - amp);
    const gapEm = parseFloat(el.dataset.gap) || 0.5;
    const id = `mq-${Math.random().toString(36).slice(2, 9)}`;
    el.querySelector('svg')?.remove();
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('width', W);
    svg.setAttribute('height', H);
    svg.style.transform = `translateY(${r2(shift)}px)`;
    // measure each item once
    const probe = document.createElementNS(SVG, 'text');
    probe.setAttribute('font-size', fs);
    svg.appendChild(probe);
    el.appendChild(svg);
    const widths = items.map((t) => { probe.textContent = t; return probe.getComputedTextLength(); });
    probe.remove();
    const gap = gapEm * fs;
    const cycle = widths.reduce((a, b) => a + b + gap, 0);
    // wave path from one half-period before the left edge to past the right edge
    const g = document.createElementNS(SVG, 'g');
    g.setAttribute('transform', `translate(0, ${r2(shift / 2)})`);
    const path = document.createElementNS(SVG, 'path');
    let d = `M${-half},${r2(low)}`;
    for (let k = 0; k * half < W + half; k++) d += ` S${r2(k * half - half / 3)},${r2(k % 2 ? low : low + amp)} ${k * half},${r2(k % 2 ? low : low + amp)}`;
    path.setAttribute('d', d);
    path.setAttribute('id', id);
    path.setAttribute('fill', 'none');
    g.appendChild(path);
    svg.appendChild(g);
    const total = path.getTotalLength();
    const text = document.createElementNS(SVG, 'text');
    text.setAttribute('font-size', fs);
    const tp = document.createElementNS(SVG, 'textPath');
    tp.setAttribute('href', `#${id}`);
    let x = 0;
    for (let rep = 0; x < total + cycle; rep++) {
      items.forEach((t, i) => {
        const ts = document.createElementNS(SVG, 'tspan');
        ts.setAttribute('x', r2(x));
        ts.textContent = t;
        tp.appendChild(ts);
        x += widths[i] + gap;
      });
      if (rep > 50) break;
    }
    text.appendChild(tp);
    svg.appendChild(text);
    const state = marquees.find((m) => m.el === el) || { el, offset: 0 };
    Object.assign(state, { tp, cycle, speed: 60 * (parseFloat(el.dataset.speed) || 1), dir: el.dataset.dir === 'right' ? 1 : -1 });
    if (!marquees.includes(state)) marquees.push(state);
    tp.setAttribute('startOffset', r2(state.offset));
  };

  let last = 0;
  const tick = (now) => {
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
    last = now;
    for (const m of marquees) {
      if (m.paused || !m.visible) continue;
      m.offset += m.dir * m.speed * dt;
      if (m.offset <= -m.cycle) m.offset += m.cycle;
      if (m.offset > 0) m.offset -= m.cycle;
      m.tp.setAttribute('startOffset', r2(m.offset));
    }
    requestAnimationFrame(tick);
  };

  // ---------- layout pass (runs on load, font load and resize) ----------
  // ---------- Instagram without posts ----------
  // The Instagram block starts one grid row above the end of the heading over it, so the pictures
  // tuck under the heading as on the old site. With no posts the block holds only a link to the
  // profile, which is moved down to sit just below the heading's words at any width.
  const igLink = () => {
    for (const box of $$('.ig.is-empty')) {
      const fe = box.closest('.fe');
      const block = box.closest('.fe-block');
      if (!fe || !block) continue;
      box.style.paddingTop = '';
      const r = box.getBoundingClientRect();
      let bottom = r.top;
      for (const other of fe.children) {
        if (other === block) continue;
        const o = other.getBoundingClientRect();
        if (o.top >= r.top || o.bottom <= r.top || o.right <= r.left || o.left >= r.right) continue;
        const range = document.createRange();
        range.selectNodeContents(other);
        for (const line of range.getClientRects()) {
          if (line.width && line.top < r.top + 1) bottom = Math.max(bottom, line.bottom);
        }
      }
      if (bottom > r.top) box.style.paddingTop = `${Math.ceil(bottom - r.top)}px`;
    }
  };

  const layout = () => {
    // The first section starts below the header, which grows when its links wrap.
    const hdr = document.querySelector('.hdr');
    if (hdr) document.documentElement.style.setProperty('--hdr-h', `${hdr.offsetHeight}px`);
    fitText();
    igLink();
    $$('.marquee').forEach(buildMarquee);
    highlights();
    dividers();
    $$('.car').forEach(carouselLayout);
  };

  // ---------- header: dropdowns and mobile menu ----------
  const initHeader = () => {
    for (const f of $$('.nav-folder')) {
      const btn = f.querySelector('.nav-folder-title');
      btn.addEventListener('click', () => {
        const open = !f.classList.contains('is-open');
        $$('.nav-folder.is-open').forEach((x) => { x.classList.remove('is-open'); x.querySelector('.nav-folder-title').setAttribute('aria-expanded', 'false'); });
        f.classList.toggle('is-open', open);
        btn.setAttribute('aria-expanded', String(open));
      });
    }
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.nav-folder')) $$('.nav-folder.is-open').forEach((x) => x.classList.remove('is-open'));
    });

    const burger = document.querySelector('.burger');
    const menu = document.getElementById('site-menu');
    if (!burger || !menu) return;
    const root = menu.querySelector('.menu-root');
    const showPanel = (sub) => {
      $$('.menu-sub', menu).forEach((p) => { p.classList.remove('is-active'); });
      menu.classList.toggle('in-sub', !!sub);
      if (sub) {
        sub.hidden = false;
        requestAnimationFrame(() => sub.classList.add('is-active'));
        root.classList.add('is-away');
      } else {
        root.classList.remove('is-away');
      }
    };
    const setOpen = (open) => {
      document.body.classList.toggle('menu-open', open);
      burger.setAttribute('aria-expanded', String(open));
      burger.querySelector('.sr-only').textContent = open ? 'Close menu' : 'Open menu';
      if (open) {
        menu.hidden = false;
        requestAnimationFrame(() => menu.classList.add('is-visible'));
      } else {
        menu.classList.remove('is-visible');
        setTimeout(() => { if (!document.body.classList.contains('menu-open')) { menu.hidden = true; showPanel(null); } }, 300);
      }
    };
    burger.addEventListener('click', () => setOpen(!document.body.classList.contains('menu-open')));
    menu.addEventListener('click', (e) => {
      const f = e.target.closest('[data-folder]');
      if (f) return showPanel(document.getElementById(f.dataset.folder));
      if (e.target.closest('[data-back]')) return showPanel(null);
      if (e.target.closest('a')) setOpen(false);
      return undefined;
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.classList.contains('menu-open')) setOpen(false); });
    window.matchMedia('(min-width: 800px)').addEventListener('change', (e) => { if (e.matches) setOpen(false); });
  };

  // ---------- carousels (list sections) ----------
  // Columns follow the old site: one up to 575px wide, at most two up to 991px, then the section's count.
  const carCols = (car) => {
    const max = parseInt(car.dataset.cols, 10) || 1;
    const w = window.innerWidth;
    return w <= 575 ? 1 : w <= 991 ? Math.min(2, max) : max;
  };
  const carouselLayout = (car) => {
    const media = car.querySelector('.li-media');
    if (media) car.style.setProperty('--arrow-top', `${media.offsetTop + media.offsetHeight / 2}px`);
    car._go?.(car._i || 0, true);
  };
  const initCarousels = () => {
    for (const car of $$('.car')) {
      const track = car.querySelector('.car-track');
      const items = $$(':scope > .li', track);
      const n = items.length;
      const loop = car.dataset.loop === 'true' && n > 1;
      // A looping carousel gets a full set of copies on each side, so the neighbor slides
      // that peek in at the screen edges are always filled, as on the old site.
      let lead = 0;
      if (loop) {
        const copy = (li) => { const c = li.cloneNode(true); c.setAttribute('aria-hidden', 'true'); c.inert = true; c.classList.add('is-copy'); return c; };
        track.prepend(...items.map(copy));
        track.append(...items.map(copy));
        lead = n;
      }
      const prev = car.querySelector('.car-prev');
      const next = car.querySelector('.car-next');
      const step = () => { const all = track.children; return all[1] ? all[1].getBoundingClientRect().left - all[0].getBoundingClientRect().left : 0; };
      const place = (i, animate) => {
        track.classList.toggle('is-moving', !!animate);
        track.style.transform = `translateX(${-(i + lead) * step()}px)`;
      };
      const go = (i, instant) => {
        const max = Math.max(0, n - carCols(car));
        if (!loop) i = Math.max(0, Math.min(max, i));
        car._i = i;
        place(i, !instant && !reduceMotion);
        if (prev && !loop) prev.classList.toggle('is-hidden', i <= 0);
        if (next && !loop) next.classList.toggle('is-hidden', i >= max);
        if (loop && (i < 0 || i >= n)) {
          const wrapped = (i + n) % n;
          const snap = () => { car._i = wrapped; place(wrapped, false); };
          if (track.classList.contains('is-moving')) track.addEventListener('transitionend', snap, { once: true });
          else snap();
        }
      };
      car._go = go;
      prev?.addEventListener('click', () => go((car._i || 0) - 1));
      next?.addEventListener('click', () => go((car._i || 0) + 1));
      swipe(car, () => go((car._i || 0) + 1), () => go((car._i || 0) - 1));
      go(0, true);
    }
  };

  const swipe = (el, next, prev) => {
    let x0 = null;
    el.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    el.addEventListener('touchend', (e) => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0;
      if (Math.abs(dx) > 40) (dx < 0 ? next : prev)();
      x0 = null;
    });
  };

  // ---------- banner slideshow ----------
  const initBanners = () => {
    for (const bn of $$('.bn')) {
      const slides = $$('.bn-slide', bn);
      if (slides.length < 2) continue;
      let i = 0;
      const go = (n) => {
        slides[i].classList.remove('is-active');
        i = (n + slides.length) % slides.length;
        slides[i].classList.add('is-active');
      };
      bn.querySelector('.bn-prev')?.addEventListener('click', () => go(i - 1));
      bn.querySelector('.bn-next')?.addEventListener('click', () => go(i + 1));
      swipe(bn, () => go(i + 1), () => go(i - 1));
    }
  };

  // ---------- gallery block slideshow ----------
  const loadImg = (img) => {
    if (!img || img.getAttribute('src')) return;
    if (img.dataset.srcset) img.srcset = img.dataset.srcset;
    img.src = img.dataset.src;
  };
  const initSlideshows = () => {
    for (const gs of $$('.gs')) {
      const slides = $$('.gs-slide', gs);
      const thumbs = $$('.gs-thumb', gs);
      const strip = gs.querySelector('.gs-thumbs');
      let i = 0;
      let timer = null;
      const go = (n) => {
        slides[i].classList.remove('is-active');
        thumbs[i]?.classList.remove('is-active');
        i = (n + slides.length) % slides.length;
        [i, (i + 1) % slides.length, (i - 1 + slides.length) % slides.length].forEach((k) => loadImg(slides[k].querySelector('img')));
        slides[i].classList.add('is-active');
        const t = thumbs[i];
        if (t) {
          t.classList.add('is-active');
          if (strip) strip.scrollTo({ left: t.offsetLeft - strip.clientWidth / 2 + t.offsetWidth / 2, behavior: reduceMotion ? 'auto' : 'smooth' });
        }
      };
      const secs = parseFloat(gs.dataset.autoplay);
      const start = () => { if (secs && !reduceMotion && !timer) timer = setInterval(() => go(i + 1), secs * 1000); };
      const stop = () => { clearInterval(timer); timer = null; };
      gs.querySelector('.gs-prev')?.addEventListener('click', () => { stop(); go(i - 1); });
      gs.querySelector('.gs-next')?.addEventListener('click', () => { stop(); go(i + 1); });
      thumbs.forEach((t, k) => t.addEventListener('click', () => { stop(); go(k); }));
      swipe(gs.querySelector('.gs-stage'), () => { stop(); go(i + 1); }, () => { stop(); go(i - 1); });
      gs.addEventListener('mouseenter', stop);
      gs.addEventListener('mouseleave', start);
      if ('IntersectionObserver' in window) {
        new IntersectionObserver(([e]) => { if (e.isIntersecting) { loadImg(slides[1]?.querySelector('img')); start(); } else stop(); }).observe(gs);
      } else start();
    }
  };

  // ---------- lightbox (photo grids) ----------
  const initLightbox = () => {
    const groups = $$('[data-lightbox-group]');
    if (!groups.length) return;
    const lb = document.createElement('div');
    lb.className = 'lb';
    lb.hidden = true;
    lb.setAttribute('role', 'dialog');
    lb.setAttribute('aria-modal', 'true');
    lb.setAttribute('aria-label', 'Photo viewer');
    // Light see-through backdrop with thin dark controls, as on the old site.
    lb.innerHTML = '<div class="lb-bg"></div><div class="lb-stage"><img alt=""></div>'
      + '<button type="button" class="lb-close" aria-label="Close"><svg viewBox="0 0 40 40" aria-hidden="true"><path d="M4.3 35.7 35.7 4.3M4.3 4.3l31.4 31.4"/></svg></button>'
      + '<button type="button" class="lb-prev" aria-label="Previous photo"><svg viewBox="0 0 9.75 18" aria-hidden="true"><path d="M7.3 16.5 2.5 9l4.8-7.5"/></svg></button>'
      + '<button type="button" class="lb-next" aria-label="Next photo"><svg viewBox="0 0 9.75 18" aria-hidden="true"><path d="M2.45 1.5 7.25 9l-4.8 7.5"/></svg></button>';
    document.body.appendChild(lb);
    const im = lb.querySelector('img');
    let links = [];
    let i = 0;
    let opener = null;
    const show = (n) => {
      i = (n + links.length) % links.length;
      im.src = links[i].href;
      im.alt = links[i].querySelector('img')?.alt || '';
    };
    const close = () => { lb.hidden = true; document.body.style.overflow = ''; opener?.focus(); };
    for (const g of groups) {
      g.addEventListener('click', (e) => {
        const a = e.target.closest('a[data-lightbox]');
        if (!a) return;
        e.preventDefault();
        links = $$('a[data-lightbox]', g);
        opener = a;
        show(links.indexOf(a));
        lb.hidden = false;
        document.body.style.overflow = 'hidden';
        lb.querySelector('.lb-close').focus();
      });
    }
    lb.querySelector('.lb-close').addEventListener('click', close);
    lb.querySelector('.lb-prev').addEventListener('click', () => show(i - 1));
    lb.querySelector('.lb-next').addEventListener('click', () => show(i + 1));
    lb.addEventListener('click', (e) => { if (e.target.matches('.lb, .lb-bg, .lb-stage')) close(); });
    swipe(lb, () => show(i + 1), () => show(i - 1));
    document.addEventListener('keydown', (e) => {
      if (lb.hidden) return;
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowLeft') show(i - 1);
      if (e.key === 'ArrowRight') show(i + 1);
    });
  };

  // ---------- forms (Web3Forms) ----------
  const initForms = () => {
    for (const form of $$('form.form')) {
      const msg = form.querySelector('.form-msg');
      const say = (text) => { msg.hidden = false; msg.textContent = text; };
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (form.dataset.ready !== 'true') {
          say('Online forms are not connected yet. Please email info@kardiachurch.org and we will get back to you.');
          return;
        }
        if (!form.reportValidity()) return;
        const btn = form.querySelector('.form-submit');
        btn.disabled = true;
        try {
          const res = await fetch(form.action, { method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' } });
          const out = await res.json().catch(() => ({}));
          if (!res.ok || out.success === false) throw new Error(out.message || 'Send failed');
          form.classList.add('is-sent');
          say(msg.dataset.success || 'Thank you!');
        } catch {
          say('Sorry, that did not go through. Please try again, or email info@kardiachurch.org.');
        } finally {
          btn.disabled = false;
        }
      });
    }
  };

  // ---------- reveal on scroll ----------
  const initReveal = () => {
    const html = document.documentElement;
    if (!('IntersectionObserver' in window)) { html.classList.remove('anim'); return; }
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add('is-in');
        io.unobserve(e.target);
      }
    }, { rootMargin: '0px 0px -5% 0px' });
    $$('.fe-block, .g-anim .g-item').forEach((el) => io.observe(el));
    const mio = new IntersectionObserver((entries) => {
      for (const e of entries) { const m = marquees.find((x) => x.el === e.target); if (m) m.visible = e.isIntersecting; }
    });
    $$('.marquee').forEach((el) => mio.observe(el));
  };

  // ---------- start ----------
  const start = () => {
    document.documentElement.classList.add('js-ready');
    $$('video[data-rate]').forEach((v) => { v.playbackRate = parseFloat(v.dataset.rate); });
    initHeader();
    initCarousels();
    initBanners();
    initSlideshows();
    initLightbox();
    initForms();
    layout();
    initReveal();
    for (const el of $$('.marquee[data-pause]')) {
      el.addEventListener('mouseenter', () => { const m = marquees.find((x) => x.el === el); if (m) m.paused = true; });
      el.addEventListener('mouseleave', () => { const m = marquees.find((x) => x.el === el); if (m) m.paused = false; });
    }
    if (!reduceMotion) requestAnimationFrame(tick);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(layout);
    window.addEventListener('load', layout);
    // A phone's address bar slides in and out while scrolling, which changes the window's height.
    // The layout depends on the width, so only a change of width redoes it.
    let rt;
    let lastWidth = window.innerWidth;
    window.addEventListener('resize', () => {
      if (window.innerWidth === lastWidth) return;
      lastWidth = window.innerWidth;
      clearTimeout(rt);
      rt = setTimeout(layout, 120);
    });
    // Sections that change height (a taller window, a photo arriving) get their edges and
    // highlights placed again.
    if ('ResizeObserver' in window) {
      let pending = false;
      new ResizeObserver(() => {
        if (pending) return;
        pending = true;
        requestAnimationFrame(() => { pending = false; dividers(); highlights(); });
      }).observe(document.querySelector('main') || document.body);
    }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
