export function gridCells(width, height, settings) {
  const { cellWidth, cellHeight, left, top, gapX, gapY, start, count } = settings;
  const values = [cellWidth, cellHeight, left, top, gapX, gapY, start, count];
  if (!values.every(Number.isInteger) || values.some((n) => n < 0) || !cellWidth || !cellHeight || !start || !count) {
    throw new Error('Use whole numbers. Frame size, starting cell and frame count must be at least 1.');
  }
  const columns = Math.floor((width - left + gapX) / (cellWidth + gapX));
  const rows = Math.floor((height - top + gapY) / (cellHeight + gapY));
  if (columns <= 0 || rows <= 0) throw new Error('The grid does not fit this image.');
  if (start - 1 + count > columns * rows) throw new Error('There are only ' + columns * rows + ' cells in this grid.');
  if (count > 128) throw new Error('Import up to 128 frames at a time.');
  const cells = Array.from({ length: count }, (_, i) => {
    const index = start - 1 + i;
    return {
      x: left + (index % columns) * (cellWidth + gapX),
      y: top + Math.floor(index / columns) * (cellHeight + gapY),
      w: cellWidth,
      h: cellHeight,
    };
  });
  return { cells, columns, rows };
}
