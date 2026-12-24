import { loadRaster } from './image-import.js';
import { scanSheet, sheetLimits } from './sheet-scan.js';
import { findVariants } from './sprite-parts.js';

// Source sheets stay in memory until the Studio closes. Projects only store the
// parts that were used.
export const sheets = [];
let nextId = 1;

export async function readSheet(file) {
  const { canvas } = await loadRaster(file, sheetLimits);
  const image = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  return scanSheet(image);
}

export function keepSheet(name, scan) {
  const title = name.replace(/\.[^.]+$/, '').slice(0, 32) || 'Sheet';
  const old = sheets.findIndex(s => s.name === title && s.image.width === scan.image.width && s.image.height === scan.image.height);
  const sheet = { ...scan, name: title, id: nextId++, variants: findVariants(scan) };
  if (old >= 0) sheets.splice(old, 1, sheet); else sheets.push(sheet);
  return sheet;
}

export function dropSheet(sheet) {
  const i = sheets.indexOf(sheet);
  if (i >= 0) sheets.splice(i, 1);
}
