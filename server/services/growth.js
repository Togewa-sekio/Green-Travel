import { BADGES, challengePhase } from '../domain/growth.js';
import { weekStart, shiftDay, parseTripTime } from '../domain/travel.js';
import { fail, requireAdmin } from '../domain/errors.js';
import { addPoints } from './points.js';

export function awardBadges(repositories, userId) {
  const totals = repositories.growth.totals(userId);
  for (const badge of BADGES)
    if (totals[badge.field] >= badge.threshold) {
      repositories.growth.awardBadge(userId, badge.code, new Date().toISOString());
    }
  return totals;
}
export function createGrowthService({
  unitOfWork,
  repositories,
  now = () => new Date().toISOString(),
}) {
  return {
    read(actor) {
      const uid = actor.id,
        r = repositories;
      const totals = unitOfWork.run((scoped) => awardBadges(scoped, uid));
      const start = weekStart(),
        end = shiftDay(start, 6);
      const goal = r.growth.goal(uid, start) || null;
      const grams = r.growth.weeklyGrams(uid, start, end);
      const earned = new Map(r.growth.badges(uid).map((b) => [b.code, b.awarded_at]));
      const challenges = r.growth.challenges(uid).map((c) => {
        const progress = c.joined_at ? r.growth.challengeGrams(uid, c.starts_at, c.ends_at) : 0;
        return {
          ...c,
          grams: progress,
          achieved: progress >= c.target_grams,
          claimed: !!r.growth.reward(c.id, uid),
          phase: challengePhase(c, Date.now()),
        };
      });
      return {
        weekStart: start,
        weekEnd: end,
        goal: goal && { ...goal, grams, achieved: grams >= goal.target_grams },
        weeklyGrams: grams,
        totals,
        badges: BADGES.map((b) => ({ ...b, awardedAt: earned.get(b.code) || null })),
        challenges,
      };
    },
    setGoal({ actor, body }, r) {
      if (r.growth.goal(actor.id, weekStart()))
        fail('conflict', '本周已经设置目标，每周只能设置一次');
      const grams = Math.round(body.targetKg * 1000);
      if (grams < 1) fail('invalid', '目标至少为 0.001 kg CO₂e');
      r.growth.createGoal(actor.id, weekStart(), grams, now());
      return { ok: true };
    },
    createChallenge({ actor, body }, r) {
      requireAdmin(actor);
      const start = parseTripTime(body.startsAt),
        end = parseTripTime(body.endsAt);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end <= Date.now())
        fail('invalid', '活动时间须为有效北京时间，结束晚于开始且不能已经结束');
      const grams = Math.round(body.targetKg * 1000);
      if (grams < 1) fail('invalid', '挑战目标至少为 0.001 kg CO₂e');
      const result = r.growth.createChallenge(actor.id, body, grams, now());
      return { id: Number(result.lastInsertRowid) };
    },
    join({ actor, params }, r) {
      if (actor.role !== 'user') fail('forbidden', '管理员负责发布挑战，普通用户可以报名');
      const c = r.growth.challenge(params.id);
      if (!c) fail('missing', '挑战不存在');
      if (parseTripTime(c.ends_at) <= Date.now()) fail('conflict', '挑战已结束，不能报名');
      if (r.growth.member(c.id, actor.id)) fail('conflict', '你已报名该挑战');
      r.growth.join(c.id, actor.id, now());
      return { ok: true };
    },
    claim({ actor, params }, r) {
      if (actor.role !== 'user') fail('forbidden', '仅参与挑战的普通用户可以领取奖励');
      const c = r.growth.challenge(params.id);
      if (!c) fail('missing', '挑战不存在');
      if (!r.growth.member(c.id, actor.id)) fail('conflict', '请先报名挑战');
      if (r.growth.reward(c.id, actor.id)) fail('conflict', '该挑战奖励已经领取');
      if (r.growth.challengeGrams(actor.id, c.starts_at, c.ends_at) < c.target_grams)
        fail('conflict', '尚未完成挑战目标');
      r.growth.createReward(c.id, actor.id, c.reward_points, now());
      addPoints(r, actor.id, c.reward_points, 'challenge', `挑战奖励：${c.name}`);
      return { points: c.reward_points };
    },
  };
}
