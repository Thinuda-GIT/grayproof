'use strict';
const G = GrayProof;
const $ = (s) => document.querySelector(s);
const make = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const swatch = (c) => { const i = make('i'); i.style.background = G.toHex(c); return i; };
const count = (n, one, many) => (n === 1 ? `One ${one}` : `${n} ${many}`);

const MAX = 4000; // longest side kept, in pixels
let result = null;

function paint(id, px, w, h) {
  const c = $(id);
  c.width = w;
  c.height = h;
  c.getContext('2d').putImageData(new ImageData(px, w, h), 0, 0);
}

function sizeDown(source, w, h, limit) {
  const k = Math.min(1, limit / Math.max(w, h));
  const c = make('canvas', { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) });
  const x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingEnabled = limit === MAX; // smoothing would invent colors that are not in the picture
  x.drawImage(source, 0, 0, c.width, c.height);
  return x.getImageData(0, 0, c.width, c.height);
}

function show(source, w, h, name) {
  $('#error').hidden = true;
  const full = sizeDown(source, w, h, MAX), small = sizeDown(source, w, h, 1000);
  const px = G.onWhite(full.data);
  const { colors, ink, text, photo, rough } = G.palette(G.onWhite(small.data), small.width, small.height);
  const found = G.clashes(colors, ink), data = colors.filter((_, i) => i > 0 && !ink[i]);
  paint('#before', px, full.width, full.height);
  paint('#gray', G.toGray(px), full.width, full.height);
  $('#before').setAttribute('aria-label', name);

  const box = $('#report');
  box.replaceChildren();
  $('#fixed').hidden = true;
  if (photo) {
    box.append(make('h2', { textContent: 'Too many colors to check in pairs' }), make('p', { textContent: 'Photos, heatmaps and gradients blend from one color into the next. Compare the two pictures above instead: if you can still see what matters in the gray one, it will print well.' }));
    return;
  }
  // Say what was compared, so nobody trusts an answer that missed something
  const compared = make('div', { className: 'compared' }, make('p', { textContent: 'Colors I compared, on this background:' }),
    make('ul', {}, ...colors.filter((_, i) => !ink[i]).map((c) => make('li', {}, swatch(c), make('code', { textContent: G.toHex(c) })))),
    make('p', { className: 'quiet', textContent: `Text and grid lines are left out. If a color from your chart is missing here, it was too thin or faint to read, so check it in the pictures above.${rough ? ' This picture was saved as a JPG, which smears thin lines. A PNG gives a surer answer.' : ''}` }));
  if (!found.length) {
    box.append(make('h2', { textContent: 'Good to print' }), make('p', { textContent: data.length > 1 ? `The ${data.length} colors stay apart in black and white.` : data.length ? 'There is only one color here besides the background, so nothing can be mixed up.' : 'I found only black, white and gray, so printing changes nothing.' }), compared);
    return;
  }
  const same = found.filter((c) => c.verdict === 'same').length;
  box.append(make('h2', { textContent: same ? `${count(same, 'pair of colors', 'pairs of colors')} will look the same` : `${count(found.length, 'pair of colors', 'pairs of colors')} will be hard to tell apart` }));
  const gray = (c) => { const v = Math.round(G.grayFast(c)); return [v, v, v]; };
  box.append(make('ul', { className: 'pairs' }, ...found.map((c) => {
    const a = colors[c.a], b = colors[c.b];
    const text = (c.verdict === 'same' ? 'Look the same' : 'Hard to tell apart') + (c.everywhere ? '' : ' on some printers');
    return make('li', { className: 'pair' }, make('div', { className: 'blocks', ariaHidden: 'true' }, swatch(a), swatch(b), swatch(gray(a)), swatch(gray(b))),
      make('b', { textContent: text }), make('code', { textContent: `${G.toHex(a)}${c.a === 0 ? ' (background)' : ''} and ${G.toHex(b)}` }));
  })));

  box.append(compared);

  const better = G.fix(colors, ink, text);
  if (!better) {
    box.append(make('p', { textContent: text.some(Boolean)
      ? 'There are too many colors to separate by shade and still keep the words on them readable. Move the words off the colors and try again, add patterns, or split this into two charts.'
      : 'There are too many colors to separate by shade alone. Gray only has room for about five clear steps. Add patterns, different line styles or direct labels, or split this into two charts.' }));
    return;
  }
  const out = G.recolor(px, colors, better);
  paint('#after', out, full.width, full.height);
  paint('#after-gray', G.toGray(out), full.width, full.height);
  const changed = colors.map((c, i) => [c, better[i]]).filter(([p, q]) => G.toHex(p) !== G.toHex(q));
  $('#swaps').replaceChildren(...changed.map((pair) => make('tr', {}, ...pair.map((c) => make('td', {}, swatch(c), G.toHex(c))))));
  $('#fixed').hidden = false;
  result = { name: name.replace(/\.[^.]*$/, ''), text: changed.map(([p, q]) => `${G.toHex(p)} -> ${G.toHex(q)}`).join('\n') };
}

function fail(text) { $('#error').textContent = text; $('#error').hidden = false; }

async function open(file) {
  if (!file) return;
  let url;
  try {
    url = URL.createObjectURL(file);
    const img = make('img', { src: url });
    await img.decode();
    // Some drawings (SVG) have no size of their own
    show(img, img.naturalWidth || 1200, img.naturalHeight || 800, file.name || 'Pasted picture');
  } catch {
    fail(/\.pdf$|pdf/i.test(file.name + file.type) ? 'That is a PDF. Take a screenshot of the chart and paste it here instead.' : 'That file is not a picture this browser can open. Try a PNG or JPG, or paste a screenshot.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

$('#choose').onclick = () => $('#file').click();
$('#file').onchange = (e) => { open(e.target.files[0]); e.target.value = ''; };
addEventListener('paste', (e) => { const f = [...e.clipboardData.files][0]; if (f) open(f); else fail('There is no picture on the clipboard. Take a screenshot first, then press Ctrl+V here.'); });
addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('over'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('over'); });
addEventListener('drop', (e) => { e.preventDefault(); document.body.classList.remove('over'); open(e.dataTransfer.files[0]); });

$('#save').onclick = () => $('#after').toBlob((blob) => {
  const url = URL.createObjectURL(blob);
  make('a', { href: url, download: `${result.name}-grayproof.png` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
});
$('#copy').onclick = async () => {
  try { await navigator.clipboard.writeText(result.text); $('#copy').textContent = 'Copied'; } catch { prompt('Copy this text:', result.text); }
  setTimeout(() => { $('#copy').textContent = 'Copy the new colors'; }, 2000);
};

// A made-up chart, so the page explains itself before anyone adds a picture
function example() {
  const c = make('canvas', { width: 1000, height: 560 }), x = c.getContext('2d');
  const colors = ['#d1495b', '#3a8f5c', '#3d6fb6'], names = ['Series A', 'Series B', 'Series C'];
  const rows = [[62, 48, 30], [40, 71, 55], [83, 36, 64], [51, 60, 92]];
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, 1000, 560);
  x.font = '600 24px Arial, sans-serif'; x.fillStyle = '#222222'; x.fillText('Example chart', 50, 52);
  x.font = '20px Arial, sans-serif';
  names.forEach((n, i) => { x.fillStyle = colors[i]; x.fillRect(480 + i * 165, 32, 26, 26); x.fillStyle = '#222222'; x.fillText(n, 516 + i * 165, 52); });
  x.fillRect(50, 480, 900, 3);
  rows.forEach((row, r) => {
    row.forEach((v, i) => { x.fillStyle = colors[i]; x.fillRect(75 + r * 225 + i * 58, 480 - v * 4, 54, v * 4); });
    x.fillStyle = '#222222'; x.fillText(`Group ${r + 1}`, 120 + r * 225, 516);
  });
  show(c, 1000, 560, 'Example chart');
}
example();
