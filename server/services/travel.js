import {
  day,
  shiftDay,
  estimate,
  MODES,
  RULES,
  attendancePeriods,
  parseTripTime,
  cappedTravelPoints,
} from '../domain/travel.js';
import { fail } from '../domain/errors.js';
import { addPoints } from './points.js';

export function attendance(repositories, uid) {
  return attendancePeriods().map((p) => {
    const count = repositories.travel.distinctDays(uid, p.start, p.end);
    const days = Math.round((new Date(p.end) - new Date(p.start)) / 86400000) + 1;
    return {
      ...p,
      count,
      days,
      claimed: !!repositories.travel.reward(uid, p.kind, p.start),
      eligible: count === days,
    };
  });
}
export function createTravelService({ awardBadges, now = () => new Date().toISOString() }) {
  return {
    submit({ actor, body }, r) {
      const started = parseTripTime(body.startedAt),
        ended = parseTripTime(body.endedAt);
      if (!Number.isFinite(started) || !Number.isFinite(ended))
        fail('invalid', '出行日期或时间无效');
      if (ended <= started) fail('invalid', '结束时间必须晚于出发时间');
      if (ended > Date.now()) fail('invalid', '不能提交尚未结束的出行，请检查结束时间');
      const date = body.startedAt.slice(0, 10);
      if (date > day() || date < shiftDay(day(), -7))
        fail('invalid', '只能提交今天及过去 7 天内的出行');
      if (r.travel.duplicate(actor.id, body.startedAt, body.endedAt))
        fail('conflict', '这段出行已提交，请勿重复录入');
      if (r.travel.overlapping(actor.id, body.startedAt, body.endedAt))
        fail('conflict', '出行时间与已有记录重叠，请核对出发和结束时间');
      const { grams, points: raw } = estimate(body.mode, body.km);
      if (grams <= 0) fail('invalid', '里程过小，尚未产生可记录的减排量');
      const used = r.travel.dailyPoints(actor.id, date);
      const points = cappedTravelPoints(raw, used);
      const result = r.travel.create(actor.id, body, date, grams, points, now());
      r.accounts.addGrams(actor.id, grams);
      addPoints(
        r,
        actor.id,
        points,
        'travel',
        `${MODES.find((m) => m.id === body.mode).name} ${body.km} km`,
      );
      awardBadges(r, actor.id);
      return { id: Number(result.lastInsertRowid), grams, points, capped: points < raw };
    },
    checkin({ actor }, r) {
      if (r.travel.checkin(actor.id, day())) fail('conflict', '今天已经签到啦');
      r.travel.createCheckin(actor.id, day());
      addPoints(r, actor.id, RULES.checkin, 'checkin', '每日签到');
      return { points: RULES.checkin };
    },
    claimAttendance({ actor, body }, r) {
      const p = attendance(r, actor.id).find((x) => x.kind === body.kind);
      if (!p.eligible || p.claimed) fail('conflict', '未达到全勤条件或奖励已领取');
      r.travel.createReward(actor.id, p);
      addPoints(
        r,
        actor.id,
        p.reward,
        'reward',
        p.kind === 'weekly' ? '周出行全勤奖励' : '月出行全勤奖励',
      );
      return { points: p.reward };
    },
  };
}
