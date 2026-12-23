#!/usr/bin/env node
'use strict';
const G = require('./core.js');

const args = process.argv.slice(2);
const colors = args.map(G.fromHex);
if (args.length < 2 || args.includes('--help')) {
  console.log('Usage: node cli.js "#d1495b" "#3a8f5c" ["#3d6fb6" ...]\n\nChecks whether chart colors stay apart in black and white, on white paper.\nExit code 1 means some of them clash, 2 means the input was wrong.');
} else if (colors.includes(null)) {
  console.error(`"${args[colors.indexOf(null)]}" is not a color. Write colors like "#d1495b", with the quotes.`);
  process.exitCode = 2;
} else {
  const all = [[255, 255, 255], ...colors]; // color 0 is the paper
  const name = (i) => (i ? G.toHex(all[i]) : 'white paper');
  const found = G.clashes(all);
  if (!found.length) console.log('These colors stay apart in black and white.');
  else {
    process.exitCode = 1;
    for (const c of found) console.log(`${name(c.a)} and ${name(c.b)} ${c.verdict === 'same' ? 'look the same' : 'are hard to tell apart'}${c.everywhere ? '' : ' on some printers'}.`);
    const fixed = G.fix(all);
    if (fixed) console.log(`Try instead: ${fixed.slice(1).map(G.toHex).join(' ')}`);
    else console.log('There are too many colors to separate by shade. Use patterns, line styles or labels as well.');
  }
}
