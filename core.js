'use strict';
// Finds colors in a picture that look different on screen but the same when printed in
// black and white, and works out replacements. Runs in the browser and in Node.
// Pictures are RGBA bytes, as canvas getImageData() returns them. Colors are [r, g, b], 0 to 255.

const GrayProof = (() => {
  const SAME = 8;    // lightness steps (0 to 100). Closer than this looks like one shade
  const CLOSE = 15;  // closer than this is hard to match to a legend
  const DIFFERENT = 20; // two colors at least this far apart are meant to be told apart

  // ---- color maths (sRGB, CIE Lab with D65 white) ----
  const linear = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const gamma = (v) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const g = (t) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
  const light = ([r, gr, b]) => 0.2126729 * linear(r) + 0.7151522 * linear(gr) + 0.072175 * linear(b);

  function toLab(c) {
    const [r, gr, b] = c.map(linear);
    const x = f((0.4124564 * r + 0.3575761 * gr + 0.1804375 * b) / 0.95047), y = f(light(c)), z = f((0.0193339 * r + 0.119192 * gr + 0.9503041 * b) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  }
  function fromLab([L, a, b]) {
    const y = (L + 16) / 116, X = 0.95047 * g(y + a / 500), Y = g(y), Z = 1.08883 * g(y - b / 200);
    return [3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z, -0.969266 * X + 1.8760108 * Y + 0.041556 * Z, 0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z].map(gamma);
  }
  const distance = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);

  // Printers and programs turn color into gray in two common ways, and they disagree.
  // A pair is only safe if both ways keep it apart.
  const grayFast = ([r, gr, b]) => 0.299 * r + 0.587 * gr + 0.114 * b; // most drivers and image editors
  const grayTrue = (c) => gamma(light(c));                              // color-managed printing
  const steps = (v) => toLab([v, v, v])[0];
  const shades = (c) => [steps(grayFast(c)), steps(grayTrue(c))];

  const toHex = (c) => '#' + c.map((v) => Math.min(255, Math.max(0, Math.round(v))).toString(16).padStart(2, '0')).join('');
  function fromHex(text) {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text.trim());
    if (!m) return null;
    const h = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1];
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  }

  // null when there is no problem, or { verdict: 'same' | 'close', everywhere }
  function compare(p, q) {
    if (distance(toLab(p), toLab(q)) < DIFFERENT) return null;
    const a = shades(p), b = shades(q), gaps = a.map((v, i) => Math.abs(v - b[i]));
    const worst = Math.min(...gaps);
    if (worst >= CLOSE) return null;
    return { verdict: worst < SAME ? 'same' : 'close', everywhere: Math.max(...gaps) < (worst < SAME ? SAME : CLOSE) };
  }

  // Every pair that will be hard to tell apart. Colors marked as ink (text, grid lines) are skipped
  function clashes(colors, ink = []) {
    const out = [];
    for (let i = 0; i < colors.length; i++) for (let j = i + 1; j < colors.length; j++) {
      if (ink[i] || ink[j]) continue;
      const c = compare(colors[i], colors[j]);
      if (c) out.push({ a: i, b: j, ...c });
    }
    return out.sort((x, y) => (x.verdict === y.verdict ? 0 : x.verdict === 'same' ? -1 : 1));
  }

  // ---- find the main colors ----
  function onWhite(px) { // see-through pixels print as white paper
    const out = new Uint8ClampedArray(px.length);
    for (let i = 0; i < px.length; i += 4) {
      const a = px[i + 3] / 255;
      for (let k = 0; k < 3; k++) out[i + k] = px[i + k] * a + 255 * (1 - a);
      out[i + 3] = 255;
    }
    return out;
  }

  // Returns { colors, ink, text, photo, rough }. colors[0] is the background. ink marks the grays that are
  // probably only text, axes or grid lines. text says if a color has 'dark' or 'light' words on top of it, or 'both'. A color counts if it fills solid areas, or draws thin
  // marks on an even background. Soft edges and JPEG smudges do neither, so they are left out.
  function palette(px, w, h) {
    const near = (i, j, by) => Math.abs(px[i] - px[j]) <= by && Math.abs(px[i + 1] - px[j + 1]) <= by && Math.abs(px[i + 2] - px[j + 2]) <= by;
    const row = w * 4, solid = new Uint8Array(w * h), bins = new Map();
    const keyOf = ([r, g, b]) => ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    let filled = 0, uneven = 0;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = (y * w + x) * 4;
      if (!(near(i, i + 4, 10) && near(i, i - 4, 10) && near(i, i + row, 10) && near(i, i - row, 10) && near(i, i + row + 4, 10) && near(i, i + row - 4, 10) && near(i, i - row + 4, 10) && near(i, i - row - 4, 10))) continue;
      solid[y * w + x] = 1;
      filled++;
      if (!near(i, i + 4, 0)) uneven++;
      const key = keyOf([px[i], px[i + 1], px[i + 2]]);
      const b = bins.get(key) || bins.set(key, [0, 0, 0, 0]).get(key);
      b[0]++; b[1] += px[i]; b[2] += px[i + 1]; b[3] += px[i + 2];
    }
    const sorted = [...bins.values()].sort((p, q) => q[0] - p[0]), rough = uneven > filled * 0.003; // rough: saved as a JPG at some point
    const blended = sorted.slice(24).reduce((n, b) => n + b[0], 0); // photos and heatmaps have no few main colors
    const groups = [];
    for (const [n, r, gr, b] of sorted) {
      const c = [r / n, gr / n, b / n], lab = toLab(c), home = groups.find((q) => distance(q.lab, lab) < (rough ? 10 : 6));
      if (home) { home.n += n; home.keys.push(keyOf(c)); } else groups.push({ c, lab, n, keys: [keyOf(c)] });
    }
    const big = groups.filter((q) => q.n >= Math.max(24, w * h * 0.0002)).sort((p, q) => q.n - p.n);
    // Small groups that are only a see-through legend box over a color, or a JPEG smudge next to one
    const mixed = (q) => q.n < filled * 0.015 && big.some((p, i) => p.n > 3 * q.n && big.some((r, j) => j > i && r.n > 3 * q.n && between(q.c, p.c, r.c).off < 12));
    const smudge = (q) => rough && big.some((p) => p.n > 10 * q.n && distance(p.lab, q.lab) < 25);
    const found = big.filter((q) => !mixed(q) && !smudge(q));
    const photo = filled < w * h * 0.5 || found.length > 20 || blended > filled * 0.12;
    const text = photo ? [] : textOn(px, w, h, found);
    if (!photo) {
      const settled = new Set(found.flatMap((q) => q.keys));
      const done = solid.map((v, p) => v && settled.has(keyOf([px[p * 4], px[p * 4 + 1], px[p * 4 + 2]])));
      for (const c of thinMarks(px, w, h, done, found, rough)) found.push({ c, lab: toLab(c), n: 0 });
    }
    const kept = found.slice(0, 14);
    const ink = ({ lab: [L, a, b], n }, i) => i > 0 && Math.hypot(a, b) < (L < 30 ? 10 : 5) && n < filled * 0.03 && (n === 0 || L < 30 || L > 82);
    return { colors: kept.map((q) => q.c.map(Math.round)), ink: kept.map(ink), text: kept.map((_, i) => text[i] || ''), photo, rough };
  }

  // Words and numbers printed on a bar or slice: dark or light shapes with one color all the way round
  // them. Grid lines and the gaps between bars run on past the color, so they do not count.
  function textOn(px, w, h, found) {
    const size = w * h, owner = new Int8Array(size), seen = new Map(), spots = found.map(() => [0, 0]);
    const tinted = found.map(({ lab }) => Math.hypot(lab[1], lab[2]) > 10);
    for (let p = 0, i = 0; p < size; p++, i += 4) { // which colored area each pixel belongs to, or -1
      const key = (px[i] << 16) | (px[i + 1] << 8) | px[i + 2];
      if (!seen.has(key)) seen.set(key, found.findIndex(({ c }, k) => tinted[k] && Math.hypot(px[i] - c[0], px[i + 1] - c[1], px[i + 2] - c[2]) < 30));
      owner[p] = seen.get(key);
    }
    for (let start = 0; start < size; start++) {
      if (owner[start] !== -1) continue;
      const todo = [start], shape = [];
      let around = -1, island = true;
      owner[start] = -2; // visited
      while (todo.length) {
        const p = todo.pop(), x = p % w;
        if (x === 0 || x === w - 1 || p < w || p >= size - w) { island = false; }
        if (island) shape.push(p);
        for (const q of [x > 0 ? p - 1 : p, x < w - 1 ? p + 1 : p, p >= w ? p - w : p, p < size - w ? p + w : p]) {
          if (owner[q] === -1) { owner[q] = -2; todo.push(q); }
          else if (owner[q] >= 0 && owner[q] !== around) { if (around < 0) around = owner[q]; else island = false; }
        }
      }
      if (!island || around < 0) continue;
      for (const p of shape) {
        const step = steps(grayFast([px[p * 4], px[p * 4 + 1], px[p * 4 + 2]])) - found[around].lab[0];
        if (Math.abs(step) > 20) spots[around][step < 0 ? 0 : 1]++;
      }
    }
    return spots.map(([dark, light]) => (dark > 20 && light > 20 ? 'both' : dark > 20 ? 'dark' : light > 20 ? 'light' : ''));
  }

  // Colors used only for thin lines, small dots and text. Their pixels are mixed with the background,
  // so add up the difference from the background right across the mark: blur spreads that sum out but
  // does not change it, and its direction gives the true color.
  function thinMarks(px, w, h, done, found, rough) {
    const row = w * 4, least = Math.max(40, w * h * 0.00012), limit = Math.cos(((rough ? 10 : 4) * Math.PI) / 180);
    const ycc = (r, g, b) => { const y = 0.299 * r + 0.587 * g + 0.114 * b; return [y, 0.564 * (b - y), 0.713 * (r - y)]; };
    const rgb = ([y, cb, cr]) => { const r = y + cr / 0.713, b = y + cb / 0.564; return [r, (y - 0.299 * r - 0.114 * b) / 0.587, b].map((v) => Math.min(255, Math.max(0, v))); };
    const minus = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]], dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    const unit = (v) => { const n = Math.hypot(...v) || 1; return v.map((x) => x / n); };
    const off = (i, c) => Math.hypot(px[i] - c[0], px[i + 1] - c[1], px[i + 2] - c[2]);
    const known = found.map(({ c, n }) => ({ c, y: ycc(...c), n, marks: 0 }));
    let marks = [];
    for (const reach of [4, 7]) for (let y = reach; y < h - reach; y++) for (let x = reach; x < w - reach; x++) {
      if (done[y * w + x]) continue;
      const i = (y * w + x) * 4;
      for (const step of [4, row]) {
        const a = i - step * reach, b = i + step * reach;
        if (Math.abs(px[a] - px[b]) + Math.abs(px[a + 1] - px[b + 1]) + Math.abs(px[a + 2] - px[b + 2]) > 40) continue; // not the same background on both sides
        const ground = known.find((k) => off(a, k.c) < 24);
        if (!ground) continue;
        const far = off(i, ground.c);
        if (far < 40 || off(i - step, ground.c) > far || off(i + step, ground.c) > far) continue; // not the middle of the mark
        const sum = [0, 0, 0];
        for (let j = a; j <= b; j += step) { const d = minus(ycc(px[j], px[j + 1], px[j + 2]), ground.y); sum[0] += d[0]; sum[1] += d[1]; sum[2] += d[2]; }
        // Windows draws letters with a warm edge on the left and a cool one on the right. They cancel out: it is black text
        let warm = 0, cool = 0, total = 0;
        for (let j = Math.max(-5, -x); j <= Math.min(5, w - 1 - x); j++) { const d = minus(ycc(px[i + j * 4], px[i + j * 4 + 1], px[i + j * 4 + 2]), ground.y); cool += d[1]; warm += d[2]; total += Math.hypot(d[1], d[2]); }
        if (Math.hypot(cool, warm) < total * 0.5) sum[1] = sum[2] = 0;
        marks.push({ ground, way: unit(sum), peak: minus(ycc(px[i], px[i + 1], px[i + 2]), ground.y), exact: (px[i] << 16) | (px[i + 1] << 8) | px[i + 2] });
        done[y * w + x] = 1; // counted once
        break;
      }
    }
    const out = [];
    while (marks.length >= least) {
      // The direction shared by the most marks
      const some = marks.filter((_, i) => i % Math.ceil(marks.length / 500) === 0);
      const crowd = (m) => some.reduce((n, k) => n + (k.ground === m.ground ? Math.max(0, dot(k.way, m.way) - limit) : 0), 0);
      const lead = some.map((m) => [crowd(m), m]).reduce((p, q) => (q[0] > p[0] ? q : p))[1];
      const kind = [], rest = [];
      for (const m of marks) (m.ground === lead.ground && dot(m.way, lead.way) > limit ? kind : rest).push(m);
      marks = rest;
      if (kind.length < least) break;
      const way = unit(kind.reduce((n, m) => [n[0] + m.way[0], n[1] + m.way[1], n[2] + m.way[2]], [0, 0, 0]));
      // How far to go in that direction. In a clean picture one exact color keeps coming back. Otherwise
      // go by brightness, which survives JPEG best. A fifth of the marks may be darker: they cross other lines
      const reachOf = (peak) => (Math.abs(way[0]) > 0.35 ? peak[0] / way[0] : dot(peak, way));
      const times = new Map();
      for (const m of kind) if (dot(unit(m.peak), way) > limit) times.set(m.exact, (times.get(m.exact) || 0) + 1);
      const [often, n] = [...times].reduce((p, q) => (q[1] > p[1] ? q : p), [0, 0]);
      const t = !rough && n > kind.length * 0.05 ? reachOf(minus(ycc(often >> 16, (often >> 8) & 255, often & 255), lead.ground.y)) : kind.map((m) => reachOf(m.peak)).sort((p, q) => q - p)[Math.floor(kind.length * 0.2)];
      const y = lead.ground.y.map((v, i) => v + way[i] * t), c = rgb(y), lab = toLab(c);
      const from = (goal) => minus(goal, lead.ground.y), tint = (v) => Math.hypot(v[1], v[2]);
      const toward = (goal, room, close = limit) => { const d = from(goal), n = Math.hypot(...d); return n > 20 && dot(unit(d), way) > close && t < n * room; };
      const same = known.find((k) => distance(toLab(k.c), lab) < 12 || toward(k.y, 1.2));
      if (same) { same.marks += kind.length; continue; }
      const others = known.filter((k) => (rough ? k.n : k.marks) > 1.5 * kind.length).map((k) => unit(from(k.y)));
      // Left over where two marks touch or cross
      const crossing = others.some((p, i) => others.some((q, j) => j > i && [1, 2, 3, 4, 5, 6, 7].some((f) => dot(unit(p.map((v, a) => v * f + q[a] * (8 - f))), way) > limit)));
      // Text or a grid line on top of a color
      const onColor = tint(lead.ground.y) > 10 && ((rough && Math.abs(way[0]) > 0.9) || Array.from({ length: 16 }, (_, i) => i * 17).some((v) => toward([v, 0, 0], 1.2, rough ? 0.866 : limit)));
      // A faint JPEG halo around a color
      const halo = rough && known.some((k) => { const d = from(k.y); return kind.length < k.n * 0.3 && tint(d) > 20 && t < Math.hypot(...d) * 0.6 && (d[1] * way[1] + d[2] * way[2]) / (tint(d) * tint(way)) > 0.85; });
      if (!crossing && !onColor && !halo) { known.push({ c, y, n: kind.length, marks: kind.length }); out.push(c); }
    }
    return out;
  }

  // Where color c sits on the line from p to q: t is 0 at p and 1 at q, off is the distance from the line
  function between(c, p, q) {
    const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], len = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
    const t = len ? Math.min(1, Math.max(0, ((c[0] - p[0]) * d[0] + (c[1] - p[1]) * d[1] + (c[2] - p[2]) * d[2]) / len)) : 0;
    return { t, off: distance(c, [p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t]) };
  }

  // ---- choose replacements ----
  // Same hue, new lightness. Reduces the strength of the color until it can be shown on a screen.
  function shadeOf(lab, target, strength) {
    let lo = 0, hi = 100, c;
    for (let i = 0; i < 18; i++) {
      const L = (lo + hi) / 2;
      let k = strength;
      do { c = fromLab([L, lab[1] * k, lab[2] * k]); k *= 0.96; } while (k > 0.01 && c.some((v) => v < -0.5 || v > 255.5));
      c = c.map((v) => Math.min(255, Math.max(0, v)));
      const [p, q] = shades(c);
      if ((p + q) / 2 < target) lo = L; else hi = L;
    }
    return c.map(Math.round);
  }

  // Returns a new list of colors, or null when there are too many to separate.
  // Grays, black, white and the background (color 0) stay as they are.
  function fix(colors, ink = [], text = []) {
    if (!clashes(colors, ink).length) return colors.map((c) => [...c]);
    const labs = colors.map(toLab);
    const level = colors.map((c) => { const [p, q] = shades(c); return (p + q) / 2; });
    const still = colors.map((_, i) => i === 0 || Math.hypot(labs[i][1], labs[i][2]) < 8);
    const move = colors.map((_, i) => i).filter((i) => !still[i]).sort((a, b) => level[a] - level[b]);
    // Text on top of a color has to stay readable: about 3 to 1 contrast, or no worse than it was
    const lowest = move.map((i) => (text[i] === 'dark' || text[i] === 'both' ? Math.min(42, level[i]) : 4));
    const highest = move.map((i) => (text[i] === 'light' || text[i] === 'both' ? Math.max(56, level[i]) : 96));
    // Keep clear of the shade of text and grid lines too, or ignore them if there is not enough room
    for (const skip of [[], ink]) for (const gap of [20, 18, 16]) {
      const walls = level.filter((_, i) => still[i] && !skip[i]);
      const spots = placeAll(move.map((i) => level[i]), walls, gap, lowest, highest);
      if (!spots) continue;
      for (let strength = 1; strength > 0.05; strength *= 0.85) {
        const out = colors.map((c) => [...c]);
        move.forEach((i, k) => { out[i] = shadeOf(labs[i], spots[k], strength); });
        if (!clashes(out, skip).length) return out;
      }
    }
    return null;
  }

  // Moves sorted levels as little as possible so that all are "gap" apart and "gap" from every wall
  function placeAll(levels, walls, gap, lowest, highest) {
    const free = Array.from({ length: 101 }, (_, L) => walls.every((w) => Math.abs(w - L) >= gap));
    let rows = [], prev = null;
    levels.forEach((want, i) => {
      const row = Array(101).fill(null);
      let best = null;
      for (let L = 0; L <= 100; L++) {
        if (prev) { const p = prev[L - gap]; if (p && (!best || p.cost < best.cost)) best = { cost: p.cost, at: L - gap }; }
        if (free[L] && L >= lowest[i] && L <= highest[i] && (!prev || best)) row[L] = { cost: (L - want) ** 2 + (best ? best.cost : 0), from: best ? best.at : -1 };
      }
      rows.push(row);
      prev = row;
    });
    let at = -1;
    if (prev) prev.forEach((p, L) => { if (p && (at < 0 || p.cost < prev[at].cost)) at = L; });
    if (at < 0) return levels.length ? null : [];
    const out = [];
    for (let i = rows.length - 1; i >= 0; i--) { out.unshift(at); at = rows[i][at].from; }
    return out;
  }

  // ---- change the picture ----
  function toGray(px) {
    const out = new Uint8ClampedArray(px.length);
    for (let i = 0; i < px.length; i += 4) { out[i] = out[i + 1] = out[i + 2] = grayFast([px[i], px[i + 1], px[i + 2]]); out[i + 3] = 255; }
    return out;
  }

  function recolor(px, from, to) {
    const ends = [[0, 0, 0], [255, 255, 255]], before = [...from, ...ends], after = [...to, ...ends]; // so that text and grid lines stay as they are, soft edges included
    const seen = new Map(), out = new Uint8ClampedArray(px.length);
    const change = (c) => {
      let k = 0;
      before.forEach((p, i) => { if (distance(c, p) < distance(c, before[k])) k = i; });
      if (distance(c, before[k]) < 14) return c.map((v, i) => v - before[k][i] + after[k][i]);
      let best = null; // a soft edge: a mix of two of the colors, most often with the background
      for (let i = 0; i < before.length; i++) for (let j = i + 1; j < before.length; j++) {
        const m = between(c, before[i], before[j]), score = m.off + (i === 0 ? 0 : 6);
        if (!best || score < best.score) best = { ...m, i, j, score };
      }
      if (!best || best.off > 40) return c;
      return c.map((v, n) => v + (1 - best.t) * (after[best.i][n] - before[best.i][n]) + best.t * (after[best.j][n] - before[best.j][n]));
    };
    for (let i = 0; i < px.length; i += 4) {
      const key = (px[i] << 16) | (px[i + 1] << 8) | px[i + 2];
      let c = seen.get(key);
      if (!c) seen.set(key, (c = change([px[i], px[i + 1], px[i + 2]])));
      out[i] = c[0]; out[i + 1] = c[1]; out[i + 2] = c[2]; out[i + 3] = 255;
    }
    return out;
  }

  return { palette, clashes, compare, fix, toGray, recolor, onWhite, toHex, fromHex, toLab, fromLab, grayFast, grayTrue, shades };
})();

if (typeof module !== 'undefined') module.exports = GrayProof;
