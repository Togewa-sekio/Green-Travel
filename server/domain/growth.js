import { parseTripTime } from './travel.js';
export const BADGES = [
  {
    code: 'first_trip',
    name: '绿色第一步',
    description: '累计完成 1 次有效出行',
    field: 'trips',
    threshold: 1,
  },
  {
    code: 'ten_trips',
    name: '出行践行者',
    description: '累计完成 10 次有效出行',
    field: 'trips',
    threshold: 10,
  },
  {
    code: 'ten_kg',
    name: '减排小能手',
    description: '累计模拟减排达到 10 kg CO₂e',
    field: 'grams',
    threshold: 10000,
  },
  {
    code: 'seven_days',
    name: '七日同行',
    description: '累计在 7 个不同日期有效出行',
    field: 'days',
    threshold: 7,
  },
];

export function challengePhase(c, now) {
  return parseTripTime(c.starts_at) > now
    ? 'upcoming'
    : parseTripTime(c.ends_at) <= now
      ? 'ended'
      : 'active';
}
