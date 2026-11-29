import { toCsv } from '../csv.js';
import { MODES } from '../domain/travel.js';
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
  const csv =
    '\uFEFF出发日期,出行方式,里程(km),减排量(kgCO2e),积分,出发时间(北京时间),结束时间(北京时间)\r\n' +
    rows
      .map(
        (r) =>
          `${r.date},${MODES.find((m) => m.id === r.mode).name},${r.km},${(r.grams / 1000).toFixed(3)},${r.points},${r.started_at?.replace('T', ' ') || '时间未记录'},${r.ended_at?.replace('T', ' ') || '时间未记录'}`,
      )
      .join('\r\n');
  return csv;
}
