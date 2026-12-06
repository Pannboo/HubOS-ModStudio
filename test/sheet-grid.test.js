import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gridCells } from '../src/sheet-grid.js';

test('grid slices cells across rows with margins, gaps, and a starting cell', () => {
  const values = { cellWidth: 16, cellHeight: 20, left: 2, top: 1, gapX: 1, gapY: 2, start: 3, count: 2 };
  const result = gridCells(52, 43, values);
  assert.equal(result.columns, 3);
  assert.equal(result.rows, 2);
  assert.deepEqual(result.cells, [{ x: 36, y: 1, w: 16, h: 20 }, { x: 2, y: 23, w: 16, h: 20 }]);
  assert.throws(() => gridCells(52, 43, { ...values, count: 5 }), /only 6 cells/);
  assert.throws(() => gridCells(52, 43, { ...values, cellWidth: 0 }), /at least 1/);
  assert.throws(() => gridCells(52, 43, { ...values, cellHeight: 44 }), /does not fit/);
});
