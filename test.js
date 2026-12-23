'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('./core.js');

const WHITE = [255, 255, 255], BLACK = [0, 0, 0];
const near = (a, b, by) => assert.ok(Math.abs(a - b) <= by, `${a} is not within ${by} of ${b}`);

// Draws bars on a background, with soft edges like a real chart
function chart(colors, bg = WHITE, w = 400, h = 200) {
  const px = new Uint8ClampedArray(w * h * 4).fill(255);
  const put = (x, y, c) => px.set(c.map(Math.round), (y * w + x) * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) put(x, y, bg);
  colors.forEach((c, i) => {
    const left = 10 + i * 45, top = 20 + i * 8;
    for (let y = top; y < h - 10; y++) for (let x = left; x < left + 32; x++) {
      const edge = x === left || x === left + 31 || y === top;
      put(x, y, edge ? c.map((v, k) => (v + bg[k]) / 2) : c);
    }
  });
  return { px, w, h };
}

test('color maths agrees with published values', () => {
  const lab = (c, want) => G.toLab(c).forEach((v, i) => near(v, want[i], 0.05));
  lab([255, 0, 0], [53.24, 80.09, 67.2]);
  lab([0, 0, 255], [32.3, 79.19, -107.86]);
  lab(WHITE, [100, 0, 0]);
  lab(BLACK, [0, 0, 0]);
  near(G.grayFast([255, 0, 0]), 76.2, 0.1);
  near(G.grayTrue([255, 0, 0]), 127, 1);
  for (const c of [[12, 200, 99], [250, 3, 128], [90, 90, 90]]) G.fromLab(G.toLab(c)).forEach((v, i) => near(v, c[i], 0.5));
});

test('hex colors', () => {
  assert.deepEqual(G.fromHex('#d1495b'), [209, 73, 91]);
  assert.deepEqual(G.fromHex('0af'), [0, 170, 255]);
  assert.equal(G.fromHex('red'), null);
  assert.equal(G.fromHex('#12345'), null);
  assert.equal(G.toHex([209, 73, 91]), '#d1495b');
});

test('spots colors that merge in gray', () => {
  assert.equal(G.compare([200, 50, 50], [30, 136, 50]).verdict, 'same');
  assert.equal(G.compare(BLACK, WHITE), null);
  assert.equal(G.compare([200, 50, 50], [205, 55, 52]), null, 'nearly the same color already, so not a surprise');
  assert.equal(G.compare([255, 235, 60], WHITE).verdict, 'same', 'yellow on white disappears');
});

test('knows that printers disagree', () => {
  const c = G.compare([255, 0, 0], [118, 118, 118]);
  assert.equal(c.verdict, 'same');
  assert.equal(c.everywhere, false);
});

test('finds exactly the colors in a chart, and ignores soft edges', () => {
  const colors = [[209, 73, 91], [58, 143, 92], [61, 111, 182], [233, 162, 59], [40, 40, 40]];
  const { px, w, h } = chart(colors);
  const p = G.palette(px, w, h);
  assert.equal(p.photo, false);
  assert.deepEqual(p.colors[0], WHITE);
  assert.deepEqual(p.colors.slice(1).sort(), [...colors].sort());
  assert.deepEqual(p.ink, [false, false, false, false, false, false]);
});

test('finds thin lines too', () => {
  const { px, w, h } = chart([]);
  for (let x = 20; x < 380; x++) for (let t = 0; t < 2; t++) { px.set([209, 73, 91], ((60 + t) * w + x) * 4); px.set([61, 111, 182], ((120 + t) * w + x) * 4); }
  assert.equal(G.palette(px, w, h).colors.length, 3);
});

test('copes with JPEG-style noise', () => {
  const { px, w, h } = chart([[209, 73, 91], [58, 143, 92], [61, 111, 182]]);
  let s = 1;
  for (let i = 0; i < px.length; i++) if (i % 4 !== 3) { s = (s * 48271) % 2147483647; px[i] += (s % 7) - 3; }
  assert.equal(G.palette(px, w, h).colors.length, 4);
});

// Slanted lines 1.6 pixels wide, with soft edges
function lines(colors, w = 400, h = 240) {
  const { px } = chart([], WHITE, w, h);
  colors.forEach((c, k) => {
    for (let x = 20; x < w - 20; x++) for (let y = 0; y < h; y++) {
      const middle = 40 + k * 55 + x * 0.13, cover = Math.max(0, Math.min(y + 1, middle + 0.8) - Math.max(y, middle - 0.8));
      if (cover) px.set(c.map((v) => Math.round(v * cover + 255 * (1 - cover))), (y * w + x) * 4);
    }
  });
  return { px, w, h };
}
const has = (p, c, by) => p.colors.some((q) => { const a = G.toLab(q), b = G.toLab(c); return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < by; });

test('finds thin slanted lines, whose pixels are all mixed with the paper', () => {
  const colors = [[200, 50, 50], [30, 136, 50], [31, 119, 180]];
  const { px, w, h } = lines(colors), p = G.palette(px, w, h);
  assert.equal(p.colors.length, 4);
  for (const c of colors) assert.ok(has(p, c, 6), `${c} is missing from ${p.colors.map(G.toHex)}`);
  assert.ok(G.clashes(p.colors, p.ink).length > 0);
});

test('finds thin lines in a JPG, where the color is smeared', () => {
  const colors = [[200, 50, 50], [30, 136, 50]], { px, w, h } = lines(colors);
  let s = 5;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) { // color is stored at half size, brightness is not
    const at = [0, 1, w, w + 1].map((d) => (y * w + x + d) * 4), luma = at.map((i) => G.grayFast([px[i], px[i + 1], px[i + 2]]));
    const mean = [0, 1, 2].map((k) => at.reduce((n, i, j) => n + px[i + k] - luma[j], 0) / 4);
    at.forEach((i, j) => mean.forEach((m, k) => { s = (s * 48271) % 2147483647; px[i + k] = luma[j] + m + (s % 5) - 2; }));
  }
  const p = G.palette(px, w, h), found = G.clashes(p.colors, p.ink);
  assert.equal(p.rough, true);
  assert.equal(p.colors.length, 3, p.colors.map(G.toHex).join());
  assert.equal(found.length, 1);
});

test('the colored edges of Windows text are not chart colors', () => {
  const { px, w, h } = chart([[209, 73, 91]]);
  for (let n = 0; n < 90; n++) { // short upright strokes, warm on the left and cool on the right
    const x = 80 + (n % 30) * 9, top = 30 + Math.floor(n / 30) * 20;
    for (let y = top; y < top + 6 + (n % 3); y++) { px.set([242, 123, 0], (y * w + x) * 4); px.set([0, 121, 222], (y * w + x + 1) * 4); }
  }
  const p = G.palette(px, w, h);
  assert.deepEqual(p.colors.filter((_, i) => !p.ink[i]), [WHITE, [209, 73, 91]]);
});

test('a thin line is found even when its color lies between two bar colors', () => {
  const { px, w, h } = chart([[214, 39, 40], [31, 60, 200]]);
  for (let x = 110; x < 390; x++) for (let t = 0; t < 2; t++) px.set([130, 50, 130], ((60 + t) * w + x) * 4);
  const p = G.palette(px, w, h);
  assert.ok(has(p, [130, 50, 130], 3), p.colors.map(G.toHex).join());
});

test('black text does not count as a clash', () => {
  const { px, w, h } = chart([[70, 10, 10], [240, 170, 60]]);
  for (let x = 110; x < 390; x += 6) for (let y = 150; y < 157; y++) px.set(BLACK, (y * w + x) * 4);
  const p = G.palette(px, w, h);
  assert.ok(p.ink.some(Boolean));
  assert.ok(G.clashes(p.colors).length > 0, 'the dark red bars are close to black text');
  assert.deepEqual(G.clashes(p.colors, p.ink), []);
  assert.deepEqual(G.fix(p.colors, p.ink), p.colors);
});

test('a heatmap or gradient is not treated as a few colors', () => {
  const w = 300, h = 200, px = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 10; y < h - 10; y++) for (let x = 10; x < w - 10; x++) { const t = (x - 10) / (w - 20); px.set([68 + 185 * t, 1 + 230 * t, 84 - 47 * t], (y * w + x) * 4); }
  assert.equal(G.palette(px, w, h).photo, true);
});

test('says when a picture is a photo', () => {
  const w = 200, h = 200, px = new Uint8ClampedArray(w * h * 4).fill(255);
  let s = 1;
  for (let i = 0; i < px.length; i++) if (i % 4 !== 3) { s = (s * 48271) % 2147483647; px[i] = s % 256; }
  assert.equal(G.palette(px, w, h).photo, true);
});

test('fixes clashes for random sets of up to four colors on white, with black text', () => {
  let s = 7;
  const rnd = () => (s = (s * 48271) % 2147483647) % 256;
  let tried = 0;
  for (let n = 0; n < 300; n++) {
    const set = [WHITE, BLACK, ...Array.from({ length: 1 + (n % 4) }, () => [rnd(), rnd(), rnd()])];
    const out = G.fix(set);
    assert.ok(out, `no answer for ${set.map(G.toHex)}`);
    assert.deepEqual(G.clashes(out), [], set.map(G.toHex).join());
    assert.deepEqual(out.slice(0, 2), [WHITE, BLACK], 'paper and ink stay');
    out.flat().forEach((v) => assert.ok(Number.isInteger(v) && v >= 0 && v <= 255));
    tried++;
  }
  assert.equal(tried, 300);
});

test('keeps the hue, and leaves good charts alone', () => {
  const set = [WHITE, [209, 73, 91], [58, 143, 92], [61, 111, 182]];
  const out = G.fix(set);
  const hue = (c) => { const [, a, b] = G.toLab(c); return (Math.atan2(b, a) * 180) / Math.PI; };
  for (let i = 1; i < 4; i++) near(((hue(out[i]) - hue(set[i]) + 540) % 360) - 180, 0, 12);
  const good = [WHITE, [20, 40, 90], [240, 170, 60]];
  assert.deepEqual(G.clashes(good), []);
  assert.deepEqual(G.fix(good), good);
});

// Short upright strokes on every bar, with one soft side, like small letters
function words(colors, ink) {
  const { px, w, h } = chart(colors);
  colors.forEach((c, i) => {
    for (let x = 16 + i * 45; x < 36 + i * 45; x += 5) for (let y = 120; y < 130; y++) {
      px.set(ink, (y * w + x) * 4);
      px.set(c.map((v, k) => (v + ink[k]) / 2), (y * w + x + 1) * 4);
    }
  });
  return { px, w, h };
}

test('words printed on a color stay readable after the fix', () => {
  const colors = [[214, 39, 40], [31, 119, 180], [44, 160, 44]];
  for (const [ink, kind, readable] of [[BLACK, 'dark', (v) => v >= 36], [WHITE, 'light', (v) => v <= 64]]) {
    const { px, w, h } = words(colors, ink), p = G.palette(px, w, h);
    assert.deepEqual(p.text.filter(Boolean), [kind, kind, kind]);
    const after = G.fix(p.colors, p.ink, p.text);
    assert.deepEqual(G.clashes(after, p.ink), []);
    after.forEach((c, i) => p.text[i] && assert.ok(G.shades(c).every(readable), `${kind} words on ${G.toHex(c)}`));
    const again = G.palette(G.recolor(px, p.colors, after), w, h);
    assert.deepEqual(G.clashes(again.colors, again.ink), [], 'the repainted letters add no new colors');
  }
});

test('grid lines and gaps between bars are not words', () => {
  const colors = [[214, 39, 40], [31, 119, 180], [44, 160, 44]], { px, w, h } = chart(colors);
  for (const y of [70, 100, 130, 160]) for (let x = 0; x < w; x++) px.set([190, 190, 190], (y * w + x) * 4);
  for (const x of [25, 70, 115]) for (let y = 0; y < h; y++) px.set(WHITE, (y * w + x) * 4);
  assert.deepEqual(G.palette(px, w, h).text.filter(Boolean), []);
});

test('admits when there are too many colors', () => {
  const many = [WHITE, BLACK, ...Array.from({ length: 9 }, (_, i) => G.fromLab([50, 45 * Math.cos(i * 0.7), 45 * Math.sin(i * 0.7)]).map((v) => Math.min(255, Math.max(0, Math.round(v)))))];
  assert.equal(G.fix(many), null);
});

test('recolors the picture, including soft edges, and keeps the paper white', () => {
  const colors = [[209, 73, 91], [58, 143, 92], [61, 111, 182]];
  const { px, w, h } = chart(colors);
  const p = G.palette(px, w, h);
  const after = G.fix(p.colors);
  const out = G.recolor(px, p.colors, after);
  const at = (x, y) => [...out.slice((y * w + x) * 4, (y * w + x) * 4 + 3)];
  assert.deepEqual(at(1, 1), WHITE);
  colors.forEach((c, i) => {
    const want = after[p.colors.findIndex((q) => String(q) === String(c))];
    assert.deepEqual(at(30 + i * 45, 100), want);
    at(10 + i * 45, 100).forEach((v, k) => near(v, (want[k] + 255) / 2, 3));
  });
  const again = G.palette(out, w, h);
  assert.deepEqual(G.clashes(again.colors), [], 'the new picture passes its own check');
});

test('see-through pixels count as white paper', () => {
  assert.deepEqual([...G.onWhite(new Uint8ClampedArray([0, 0, 0, 0, 0, 0, 0, 255]))], [255, 255, 255, 255, 0, 0, 0, 255]);
});
