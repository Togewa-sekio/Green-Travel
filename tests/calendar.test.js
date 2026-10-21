import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monthDays, shiftMonth } from '../src/calendar.js';

test('month shifts correctly across year boundaries', () => {
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
});

test('calendar displays every day, Monday-first, with six stable rows', () => {
  for (const [month, days, weekday] of [
    ['2026-10', 31, 3],
    ['2026-02', 28, 6],
    ['2024-02', 29, 3],
    ['2026-06', 30, 0],
  ]) {
    const grid = monthDays(month);
    assert.equal(grid.length, 42);
    assert.equal(grid.filter(Boolean).length, days);
    assert.equal(grid[weekday], `${month}-01`);
    assert.equal(grid[weekday + days - 1], `${month}-${days}`);
    assert.ok(grid.slice(0, weekday).every((date) => date === null));
    assert.ok(grid.slice(weekday + days).every((date) => date === null));
    assert.equal(new Set(grid.filter(Boolean)).size, days);
  }
});
