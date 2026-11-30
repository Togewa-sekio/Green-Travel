import { test } from 'node:test';
import assert from 'node:assert/strict';
import { looseCsvCell } from '../server/csv.js';
import { formatTripCsv } from '../server/http/csv-presenter.js';

test('loose cells stay unquoted until they would break the row', () => {
  assert.equal(looseCsvCell('2026-11-30'), '2026-11-30');
  assert.equal(looseCsvCell(82), '82');
  assert.equal(looseCsvCell('a,b'), '"a,b"');
  assert.equal(looseCsvCell('a"b'), '"a""b"');
  assert.ok(looseCsvCell('=1+1').startsWith("'"));
});

test('trip CSV keeps the existing readable format for ordinary values', () => {
  const csv = formatTripCsv([
    {
      date: '2026-11-30',
      mode: 'ebike',
      km: 5,
      grams: 825,
      points: 82,
      started_at: '2026-11-30T08:00',
      ended_at: '2026-11-30T09:00',
    },
  ]);
  assert.ok(csv.startsWith('\uFEFF'));
  const [header, row] = csv.slice(1).split('\r\n').filter(Boolean);
  assert.equal(
    header,
    '出发日期,出行方式,里程(km),减排量(kgCO2e),积分,出发时间(北京时间),结束时间(北京时间)',
  );
  assert.equal(row, '2026-11-30,共享电动自行车,5,0.825,82,2026-11-30 08:00,2026-11-30 09:00');
});

test('trip CSV tolerates unknown modes and missing times instead of throwing', () => {
  const csv = formatTripCsv([
    {
      date: '2026-11-29',
      mode: 'legacy_mode',
      km: 1,
      grams: 100,
      points: 10,
      started_at: null,
      ended_at: null,
    },
  ]);
  assert.match(csv, /legacy_mode/);
  assert.match(csv, /时间未记录/);
});
