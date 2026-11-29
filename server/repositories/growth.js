export function createGrowthRepository(db) {
  return {
    totals: (uid) =>
      db
        .prepare(
          'SELECT COUNT(*) AS trips,COUNT(DISTINCT date) AS days,COALESCE(SUM(grams),0) AS grams FROM trips WHERE user_id=? AND grams>0',
        )
        .get(uid),
    awardBadge: (uid, code, time) =>
      db
        .prepare('INSERT OR IGNORE INTO badges(user_id,code,awarded_at) VALUES(?,?,?)')
        .run(uid, code, time),
    badges: (uid) => db.prepare('SELECT code,awarded_at FROM badges WHERE user_id=?').all(uid),
    goal: (uid, start) =>
      db.prepare('SELECT * FROM weekly_goals WHERE user_id=? AND week_start=?').get(uid, start),
    weeklyGrams: (uid, start, end) =>
      db
        .prepare(
          'SELECT COALESCE(SUM(grams),0) AS n FROM trips WHERE user_id=? AND date BETWEEN ? AND ? AND grams>0',
        )
        .get(uid, start, end).n,
    createGoal: (uid, start, grams, time) =>
      db
        .prepare(
          'INSERT INTO weekly_goals(user_id,week_start,target_grams,created) VALUES(?,?,?,?)',
        )
        .run(uid, start, grams, time),
    challenges: (uid) =>
      db
        .prepare(
          'SELECT c.*,m.joined_at FROM challenges c LEFT JOIN challenge_members m ON m.challenge_id=c.id AND m.user_id=? ORDER BY c.starts_at DESC,c.id DESC',
        )
        .all(uid),
    challenge: (id) => db.prepare('SELECT * FROM challenges WHERE id=?').get(id),
    challengeGrams: (uid, start, end) =>
      db
        .prepare(
          'SELECT COALESCE(SUM(grams),0) AS n FROM trips WHERE user_id=? AND grams>0 AND started_at>=? AND started_at<?',
        )
        .get(uid, start, end).n,
    member: (id, uid) =>
      db.prepare('SELECT 1 FROM challenge_members WHERE challenge_id=? AND user_id=?').get(id, uid),
    reward: (id, uid) =>
      db.prepare('SELECT 1 FROM challenge_rewards WHERE challenge_id=? AND user_id=?').get(id, uid),
    createChallenge: (uid, b, grams, time) =>
      db
        .prepare(
          'INSERT INTO challenges(name,description,starts_at,ends_at,target_grams,created_by,created,reward_points) VALUES(?,?,?,?,?,?,?,?)',
        )
        .run(b.name, b.description, b.startsAt, b.endsAt, grams, uid, time, b.rewardPoints),
    join: (id, uid, time) =>
      db
        .prepare('INSERT INTO challenge_members(challenge_id,user_id,joined_at) VALUES(?,?,?)')
        .run(id, uid, time),
    createReward: (id, uid, points, time) =>
      db
        .prepare(
          'INSERT INTO challenge_rewards(challenge_id,user_id,points,claimed_at) VALUES(?,?,?,?)',
        )
        .run(id, uid, points, time),
  };
}
