import { fail } from './errors.js';

export const MODES = [
  { id: 'running', name: '跑步 / 步行', factor: 0, icon: 'walk' },
  { id: 'bicycle', name: '自行车', factor: 0, icon: 'bike' },
  { id: 'bus', name: '公交车', factor: 80, icon: 'bus' },
  { id: 'shared_bike', name: '共享单车', factor: 0, icon: 'bike' },
  { id: 'ebike', name: '共享电动自行车', factor: 15, icon: 'zap' },
];
export const RULES = {
  baseline: 180,
  dailyCap: 1000,
  checkin: 2,
  weekly: 20,
  monthly: 100,
  backfillDays: 7,
};
export function day(offset = 0, now = new Date()) {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  return shiftDay(today, offset);
}
export function shiftDay(date, offset) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}
export function parseTripTime(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return NaN;
  const ms = Date.parse(`${value}:00Z`);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 16) !== value) return NaN;
  return ms - 8 * 3600000;
}
export function estimate(mode, km) {
  const rule = MODES.find((x) => x.id === mode);
  if (!rule || !Number.isFinite(km) || km <= 0 || km > 200) fail('invalid', '无效的出行参数');
  const grams = Math.round(km * (RULES.baseline - rule.factor));
  return { grams, points: Math.floor(grams / 10) };
}
export function cappedTravelPoints(raw, used) {
  return Math.max(0, Math.min(raw, RULES.dailyCap - used));
}
export function weekStart(date = day()) {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return shiftDay(date, -((weekday + 6) % 7));
}
export function attendancePeriods(today = day()) {
  // Wait until the seven-day backfill window closes before finalizing attendance.
  const cutoff = shiftDay(today, -8);
  const endWeek = shiftDay(weekStart(cutoff), 6);
  const weeklyEnd = endWeek <= cutoff ? endWeek : shiftDay(endWeek, -7);
  const month = cutoff.slice(0, 7);
  const nextMonth = new Date(`${month}-01T00:00:00Z`);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  const monthEnd = shiftDay(nextMonth.toISOString().slice(0, 10), -1);
  const monthlyEnd = monthEnd <= cutoff ? monthEnd : shiftDay(`${month}-01`, -1);
  return [
    { kind: 'weekly', start: shiftDay(weeklyEnd, -6), end: weeklyEnd, reward: RULES.weekly },
    {
      kind: 'monthly',
      start: `${monthlyEnd.slice(0, 7)}-01`,
      end: monthlyEnd,
      reward: RULES.monthly,
    },
  ];
}
