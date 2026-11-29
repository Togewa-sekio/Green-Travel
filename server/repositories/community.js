export function createCommunityRepository(db) {
  return {
    posts: (uid) =>
      db
        .prepare(
          'SELECT p.*,u.name,u.username,(SELECT COUNT(*) FROM likes WHERE post_id=p.id) AS likes,EXISTS(SELECT 1 FROM likes WHERE post_id=p.id AND user_id=?) AS liked FROM posts p JOIN users u ON u.id=p.user_id ORDER BY p.id DESC LIMIT 100',
        )
        .all(uid),
    post: (id) => db.prepare('SELECT * FROM posts WHERE id=?').get(id),
    createPost: (uid, content, time) =>
      db
        .prepare(
          'INSERT INTO posts(id,user_id,content,created) VALUES((SELECT COALESCE(MAX(id),0)+1 FROM (SELECT id FROM posts UNION ALL SELECT post_id AS id FROM reports)),?,?,?)',
        )
        .run(uid, content, time),
    deletePost: (id) => db.prepare('DELETE FROM posts WHERE id=?').run(id),
    like: (uid, id) =>
      db.prepare('INSERT OR IGNORE INTO likes(user_id,post_id) VALUES(?,?)').run(uid, id),
    unlike: (uid, id) => db.prepare('DELETE FROM likes WHERE user_id=? AND post_id=?').run(uid, id),
    existingReport: (postId, uid) =>
      db.prepare('SELECT 1 FROM reports WHERE post_id=? AND reporter_id=?').get(postId, uid),
    createReport: (postId, uid, content, reason, time) =>
      db
        .prepare(
          'INSERT INTO reports(post_id,reporter_id,content_snapshot,reason,created) VALUES(?,?,?,?,?)',
        )
        .run(postId, uid, content, reason, time),
    report: (id) => db.prepare('SELECT * FROM reports WHERE id=?').get(id),
    review: (id, status, uid, time, note) =>
      db
        .prepare('UPDATE reports SET status=?,reviewed_by=?,reviewed_at=?,review_note=? WHERE id=?')
        .run(status, uid, time, note, id),
    ownReports: (uid) =>
      db
        .prepare(
          'SELECT id,post_id,reason,status,review_note,reviewed_at,created FROM reports WHERE reporter_id=? ORDER BY id DESC',
        )
        .all(uid),
    reports: () =>
      db
        .prepare(
          "SELECT r.*,u.name AS reporter,a.name AS reviewer FROM reports r JOIN users u ON u.id=r.reporter_id LEFT JOIN users a ON a.id=r.reviewed_by ORDER BY (r.status='pending') DESC,r.id DESC",
        )
        .all(),
  };
}
export function createAuditRepository(db) {
  return {
    append: (actor, action, targetId, result, time) =>
      db
        .prepare(
          'INSERT INTO audit_log(actor_id,actor_name,action,target_id,result,created) VALUES(?,?,?,?,?,?)',
        )
        .run(actor.id, actor.name, action, targetId, result, time),
    recent: () => db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT 200').all(),
  };
}
