export function createWalletRepository(db) {
  return {
    list: (uid) => db.prepare('SELECT * FROM ledger WHERE user_id=? ORDER BY id DESC').all(uid),
    increase: (uid, amount) =>
      db.prepare('UPDATE users SET points=points+? WHERE id=?').run(amount, uid),
    balance: (uid) => db.prepare('SELECT points FROM users WHERE id=?').get(uid).points,
    append: (uid, amount, kind, label, balance, created) =>
      db
        .prepare(
          'INSERT INTO ledger(user_id,kind,label,amount,balance,created) VALUES(?,?,?,?,?,?)',
        )
        .run(uid, kind, label, amount, balance, created),
  };
}
export function createRequestRepository(db) {
  return {
    find: (uid, key) =>
      db.prepare('SELECT * FROM requests WHERE user_id=? AND key=?').get(uid, key),
    save: (uid, key, fingerprint, result) =>
      db
        .prepare('INSERT INTO requests(user_id,key,fingerprint,result) VALUES(?,?,?,?)')
        .run(uid, key, fingerprint, result),
  };
}
