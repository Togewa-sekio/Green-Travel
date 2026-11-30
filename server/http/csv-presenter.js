import { toCsv, toLooseCsv } from '../csv.js';
import { MODES } from '../domain/travel.js';

const MODE_NAMES = new Map(MODES.map((mode) => [mode.id, mode.name]));

function modeName(id) {
  return MODE_NAMES.get(id) ?? String(id ?? '');
}

export function formatUserCsv(rows) {
  const formatDate = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const csv = toCsv([
    [
      '用户ID',
      '账号',
      '昵称',
      '性别',
      '角色',
      '积分余额',
      '累计减排量(kgCO2e)',
      '出行次数',
      '累计里程(km)',
      '注册时间(北京时间)',
    ],
    ...rows.map((u) => [
      u.id,
      u.username,
      u.name,
      u.gender,
      u.role === 'admin' ? '管理员' : '普通用户',
      u.points,
      (u.grams / 1000).toFixed(3),
      u.trip_count,
      Number(u.total_km.toFixed(2)),
      formatDate.format(new Date(u.created)),
    ]),
  ]);
  return csv;
}
export function formatTripCsv(rows) {
  return toLooseCsv([
    [
      '出发日期',
      '出行方式',
      '里程(km)',
      '减排量(kgCO2e)',
      '积分',
      '出发时间(北京时间)',
      '结束时间(北京时间)',
    ],
    ...rows.map((r) => [
      r.date,
      modeName(r.mode),
      r.km,
      (r.grams / 1000).toFixed(3),
      r.points,
      r.started_at?.replace('T', ' ') || '时间未记录',
      r.ended_at?.replace('T', ' ') || '时间未记录',
    ]),
  ]);
}
