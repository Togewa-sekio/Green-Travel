export function createAccountRepository(db) {
  return {
    findByUsername: (username) => db.prepare('SELECT * FROM users WHERE username=?').get(username),
    findById: (id) => db.prepare('SELECT * FROM users WHERE id=?').get(id),
    create: (username, name, password, created) =>
      db
        .prepare('INSERT INTO users(username,name,password,created) VALUES(?,?,?,?)')
        .run(username, name, password, created),
    updateProfile: (id, name, gender) =>
      db.prepare('UPDATE users SET name=?,gender=? WHERE id=?').run(name, gender, id),
    updatePassword: (id, password) =>
      db.prepare('UPDATE users SET password=? WHERE id=?').run(password, id),
    updateRanking: (id, enabled) =>
      db.prepare('UPDATE users SET ranking_enabled=? WHERE id=?').run(Number(enabled), id),
    addGrams: (id, grams) => db.prepare('UPDATE users SET grams=grams+? WHERE id=?').run(grams, id),
    allForExport: () =>
      db
        .prepare(
          `SELECT u.id,u.username,u.name,u.gender,u.role,u.points,u.grams,u.created,
      COUNT(t.id) AS trip_count,COALESCE(SUM(t.km),0) AS total_km
      FROM users u LEFT JOIN trips t ON t.user_id=u.id GROUP BY u.id ORDER BY u.id`,
        )
        .all(),
  };
}
export function createSessionRepository(db) {
  return {
    deleteExpired: (now) => db.prepare('DELETE FROM sessions WHERE expires<?').run(now),
    create: (token, userId, expires) =>
      db
        .prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)')
        .run(token, userId, expires),
    findActive: (token, now) =>
      db.prepare('SELECT user_id FROM sessions WHERE token=? AND expires>?').get(token, now),
    remove: (token) => db.prepare('DELETE FROM sessions WHERE token=?').run(token),
    removeForUser: (id) => db.prepare('DELETE FROM sessions WHERE user_id=?').run(id),
  };
}
