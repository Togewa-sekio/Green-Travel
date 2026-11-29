import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, toCsv } from '../server/csv.js';

test('CSV preserves Unicode, delimiters, quotes and line breaks with UTF-8 BOM', () => {
  assert.equal(
    toCsv([
      ['昵称', '余额'],
      ['林,"小满"\n日常', 82],
    ]),
    '\uFEFF"昵称","余额"\r\n"林,""小满""\n日常",82\r\n',
  );
  assert.equal(csvCell(null), '""');
});
test('CSV neutralizes spreadsheet formulas including whitespace and control prefixes', () => {
  for (const text of [
    '=1+1',
    '+SUM(1,1)',
    '-1+1',
    '@SUM(1,1)',
    '  =1+1',
    '\t=1+1',
    '\rtest',
    '\ntext',
  ])
    assert.ok(csvCell(text).startsWith('"\''));
  assert.equal(csvCell(82), '82');
});
