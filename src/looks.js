// Buttons for ready-made colours: themes, palettes printed on open sheets and
// poses that a sheet repeats in other colours.
import { applyTheme, hexRgb, pack, paletteCoverage, swapPalette, themeFrom, themes } from './recolour.js';
import { colorHex } from './sprite-frames.js';
import { readCell } from './sprite-parts.js';
import { bitmap } from './frame-player.js';
import { button, element } from './ui.js';

function strip(colours) {
  const bar = element('span', undefined, 'ramp');
  for (const rgb of colours) {
    const chip = element('i');
    if (rgb) chip.style.background = colorHex(rgb);
    bar.append(chip);
  }
  return bar;
}

// pick receives (groups, keepSkin, second) => swaps. A cape starts from a theme's
// second colour so that it stands out from the armour.
const from = (colours, second) => second ? [...colours.slice(1), colours[0]] : colours;
function look(name, picture, swap, pick) {
  const chip = button('', () => pick(swap), 'look');
  chip.append(picture, element('span', name));
  return chip;
}

export function themeLooks(pick) {
  return themes.map(([name, ...colours]) => look(name, strip(colours.map(hexRgb)), (groups, keepSkin, second) => applyTheme(groups, from(colours, second), keepSkin), pick));
}

export function sheetLooks(sheets, counts, pick) {
  return sheets.map(sheet => {
    const chips = [];
    // Palettes line up shade for shade when this artwork uses one of them.
    const ranked = sheet.palettes.map(p => ({ p, ...paletteCoverage(counts, p.colours) })).sort((a, b) => b.share - a.share);
    const source = ranked[0]?.share > .2 && ranked[0].shades > 7 ? ranked[0].p : null;
    const seen = new Set();
    for (const palette of sheet.palettes) {
      const id = JSON.stringify(palette.colours);
      if (palette === source || seen.has(id)) continue;
      seen.add(id);
      const exact = source && palette.colours.length === source.colours.length;
      const style = themeFrom(palette.colours);
      // Without a match, offer a few distinct looks instead of every strip.
      if (!exact && (style.length < 2 || chips.length > 5)) continue;
      chips.push(look((exact ? 'Palette ' : 'In the style of palette ') + (sheet.palettes.indexOf(palette) + 1), strip(palette.colours),
        (groups, keepSkin, second) => exact ? swapPalette(source.colours, palette.colours) : applyTheme(groups, from(style, second), keepSkin), pick));
    }
    for (const variant of sheet.variants) {
      // Skip variants that only repaint a weapon this sprite doesn't use.
      const repainted = variant.from.filter((rgb, i) => pack(rgb) !== pack(variant.to[i]));
      if (paletteCoverage(counts, repainted).share < .2) continue;
      chips.push(look('Row ' + (variant.row + 1) + ' pose ' + (variant.column + 1), bitmap(readCell(sheet, variant.cell)),
        () => swapPalette(variant.from, variant.to), pick));
    }
    return { sheet, chips };
  }).filter(({ chips }) => chips.length);
}
