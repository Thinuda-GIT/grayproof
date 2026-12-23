# grayproof

See whether a chart will still make sense in black and white, and fix its colors if it won't.

![grayproof showing that three chart colors turn into the same gray](screenshot.png)

Use it here: https://thinuda-git.github.io/grayproof/

Red, green and blue bars look very different on screen. Photocopy them and they can all come out the same gray, so nobody can read the legend. Give grayproof a picture of your chart and it:

- shows how it will look when printed in black and white
- names the pairs of colors that turn into the same shade
- makes a fixed copy that works both on screen and on paper, and lists the new color codes

Your picture stays on your device. There is no server, and the page is set up so that it cannot send anything.

## How to use it

Open the link above, then choose a picture, drop one on the page, or paste a screenshot with Ctrl+V. To use it offline, download this repository and double-click `index.html`.

If you already know your color codes and have Node.js:

```
node cli.js "#d1495b" "#3a8f5c" "#3d6fb6"
```

The exit code is 1 when some of them clash, so you can use it in a script.

## How it decides

Programs and printers turn colors into gray in two common ways, and the results differ. grayproof tries both, and only calls two colors safe if both ways keep them at least 15 lightness steps apart out of 100. The fix keeps each hue and changes only how light or dark it is.

## What it cannot do

- Photos, heatmaps and gradients have too many colors to check in pairs. It shows you the gray version and leaves the decision to you.
- Gray only has room for about five clear steps, and fewer when words are printed on the colors. Past that, use patterns, line styles or labels.
- Text, axes and grid lines are left out. A thin gray line is left out too, even if it is data.
- JPG smears thin lines, so a thin or pale one can be missed, or look patchy in the fixed copy. Use a PNG or a screenshot when you can. The page lists the colors it compared, so you can see if one is missing.

## For developers

No dependencies and no build step. `core.js` has all the color maths, and the web page and the terminal command both use it. Run the tests with `node --test` (written for Node 24).

## License

[MIT](LICENSE)
