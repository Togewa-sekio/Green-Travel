export function createTravelRepository(db) {
  return {
    list: (uid) =>
      db
        .prepare('SELECT * FROM trips WHERE user_id=? ORDER BY date DESC,started_at DESC,id DESC')
        .all(uid),
    duplicate: (uid, start, end) =>
      db
        .prepare('SELECT id FROM trips WHERE user_id=? AND started_at=? AND ended_at=?')
        .get(uid, start, end),
    overlapping: (uid, start, end) =>
      db
        .prepare('SELECT id FROM trips WHERE user_id=? AND started_at<? AND ended_at>?')
        .get(uid, end, start),
    dailyPoints: (uid, date) =>
      db
        .prepare('SELECT COALESCE(SUM(points),0) AS n FROM trips WHERE user_id=? AND date=?')
        .get(uid, date).n,
    create: (uid, b, date, grams, points, created) =>
      db
        .prepare(
          'INSERT INTO trips(user_id,mode,km,date,grams,points,created,started_at,ended_at) VALUES(?,?,?,?,?,?,?,?,?)',
        )
        .run(uid, b.mode, b.km, date, grams, points, created, b.startedAt, b.endedAt),
    distinctDays: (uid, start, end) =>
      db
        .prepare(
          'SELECT COUNT(DISTINCT date) AS n FROM trips WHERE user_id=? AND date BETWEEN ? AND ?',
        )
        .get(uid, start, end).n,
    reward: (uid, kind, start) =>
      db
        .prepare('SELECT 1 FROM rewards WHERE user_id=? AND kind=? AND start=?')
        .get(uid, kind, start),
    createReward: (uid, p) =>
      db.prepare('INSERT INTO rewards(user_id,kind,start) VALUES(?,?,?)').run(uid, p.kind, p.start),
    checkin: (uid, date) =>
      db.prepare('SELECT 1 FROM checkins WHERE user_id=? AND date=?').get(uid, date),
    createCheckin: (uid, date) =>
      db.prepare('INSERT INTO checkins(user_id,date) VALUES(?,?)').run(uid, date),
    checkins: (uid) =>
      db
        .prepare('SELECT date FROM checkins WHERE user_id=? ORDER BY date DESC')
        .all(uid)
        .map((x) => x.date),
    exportRows: (uid) =>
      db
        .prepare(
          'SELECT date,mode,km,grams,points,started_at,ended_at FROM trips WHERE user_id=? ORDER BY date DESC,started_at DESC,id DESC',
        )
        .all(uid),
    publicRanking: (start, end) =>
      db
        .prepare(`${rankedQuery} SELECT * FROM ranked ORDER BY grams DESC,id LIMIT 100`)
        .all(start, end),
    ownRanking: (uid, start, end) =>
      db.prepare(`${rankedQuery} SELECT * FROM ranked WHERE id=?`).get(start, end, uid),
  };
}
const rankedQuery = `WITH totals AS (SELECT u.id,u.name,COALESCE(SUM(t.grams),0) AS grams FROM users u LEFT JOIN trips t ON t.user_id=u.id AND t.date BETWEEN ? AND ? WHERE u.role='user' AND u.ranking_enabled=1 GROUP BY u.id), ranked AS (SELECT *,RANK() OVER (ORDER BY grams DESC) AS rank FROM totals)`;
