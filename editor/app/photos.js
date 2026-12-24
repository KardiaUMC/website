// Preparing and uploading photos. Resizing happens here in the browser, into the three widths the
// site uses (full size up to 2500 pixels, 1000 and 300), so a large phone photo becomes small files.

import { api } from './api.js';

const SIZES = [['full', 2500], ['w1000', 1000], ['w300', 300]];

const slugify = (s) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'photo';
const randomHex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, n);

const canvasFor = (w, h) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};

// True when a PNG uses transparency, so it stays a PNG instead of becoming a JPEG.
const usesTransparency = (bmp) => {
  const w = Math.min(200, bmp.width);
  const h = Math.max(1, Math.round((bmp.height * w) / bmp.width));
  const c = canvasFor(w, h);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
};

const toBlob = (canvas, type) => new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('The photo could not be prepared.'))), type, 0.85));

// Draws in halving steps for large reductions, which keeps small copies sharp.
const resize = (bmp, w, h) => {
  let src = bmp;
  let sw = bmp.width;
  let sh = bmp.height;
  while (sw / 2 >= w * 1.5) {
    const c = canvasFor(Math.round(sw / 2), Math.round(sh / 2));
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, c.width, c.height);
    src = c; sw = c.width; sh = c.height;
  }
  const out = canvasFor(w, h);
  const g = out.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, w, h);
  return out;
};

export const preparePhoto = async (file) => {
  if (file.size > 40_000_000) throw new Error('That photo is too large (over 40 MB). Please choose a smaller one.');
  let bmp;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('This kind of file cannot be used. Please choose a JPEG or PNG photo.');
  }
  const png = file.type === 'image/png' && usesTransparency(bmp);
  const type = png ? 'image/png' : 'image/jpeg';
  const variants = {};
  for (const [key, max] of SIZES) {
    const scale = Math.min(1, max / bmp.width);
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const c = resize(bmp, w, h);
    if (!png) { // JPEG has no transparency: put the photo on white
      const g = c.getContext('2d');
      g.globalCompositeOperation = 'destination-over';
      g.fillStyle = '#fff';
      g.fillRect(0, 0, w, h);
    }
    variants[key] = { blob: await toBlob(c, type), width: w, height: h };
  }
  if (bmp.close) bmp.close();
  const name = `${slugify(file.name.replace(/\.[^.]+$/, ''))}-${randomHex(6)}.${png ? 'png' : 'jpg'}`;
  return { name, type, width: variants.full.width, height: variants.full.height, variants };
};

const blobToBase64 = (blob) => new Promise((ok, fail) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(',')[1] || '');
  r.onerror = () => fail(new Error('The photo could not be read.'));
  r.readAsDataURL(blob);
});

export const uploadPhoto = async (photo, onStep = () => {}) => {
  await api('POST', '/api/media', { name: photo.name, width: photo.width, height: photo.height });
  let n = 0;
  for (const [key] of SIZES) {
    onStep(++n, SIZES.length);
    await api('PUT', `/api/media/${photo.name}/${key}`, await blobToBase64(photo.variants[key].blob), { raw: true });
  }
  return { src: `/media/${photo.name}`, alt: '', width: photo.width, height: photo.height };
};
