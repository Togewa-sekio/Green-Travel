import { transaction } from './transaction.js';
export function migrate(db) {
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT NOT NULL COLLATE NOCASE UNIQUE, name TEXT NOT NULL, gender TEXT NOT NULL DEFAULT '未设置', password TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user', points INTEGER NOT NULL DEFAULT 0 CHECK(points>=0), grams INTEGER NOT NULL DEFAULT 0 CHECK(grams>=0), created TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS trips(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), mode TEXT NOT NULL, km REAL NOT NULL, date TEXT NOT NULL, grams INTEGER NOT NULL, points INTEGER NOT NULL, created TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS ledger(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), kind TEXT NOT NULL, label TEXT NOT NULL, amount INTEGER NOT NULL, balance INTEGER NOT NULL, created TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS checkins(user_id INTEGER NOT NULL REFERENCES users(id), date TEXT NOT NULL, PRIMARY KEY(user_id,date));
    CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL, price INTEGER NOT NULL CHECK(price>0), stock INTEGER NOT NULL CHECK(stock>=0), image TEXT NOT NULL, category TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, version INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), product_id INTEGER NOT NULL REFERENCES products(id), name TEXT NOT NULL, price INTEGER NOT NULL, quantity INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', code TEXT NOT NULL UNIQUE, created TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS posts(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), content TEXT NOT NULL, created TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS likes(user_id INTEGER NOT NULL REFERENCES users(id), post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE, PRIMARY KEY(user_id,post_id));
    CREATE TABLE IF NOT EXISTS rewards(user_id INTEGER NOT NULL REFERENCES users(id), kind TEXT NOT NULL, start TEXT NOT NULL, PRIMARY KEY(user_id,kind,start));
    CREATE TABLE IF NOT EXISTS requests(user_id INTEGER NOT NULL REFERENCES users(id), key TEXT NOT NULL, fingerprint TEXT NOT NULL, result TEXT NOT NULL, PRIMARY KEY(user_id,key));
    CREATE INDEX IF NOT EXISTS idx_trips_user_date ON trips(user_id,date);
    CREATE INDEX IF NOT EXISTS idx_trips_date ON trips(date);
    CREATE INDEX IF NOT EXISTS idx_ledger_user ON ledger(user_id,id);
    CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id,id);
    CREATE INDEX IF NOT EXISTS idx_likes_post ON likes(post_id);`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS audit_log(id INTEGER PRIMARY KEY, actor_id INTEGER NOT NULL REFERENCES users(id), actor_name TEXT NOT NULL, action TEXT NOT NULL, target_id INTEGER NOT NULL, result TEXT NOT NULL, created TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY, post_id INTEGER NOT NULL, reporter_id INTEGER NOT NULL REFERENCES users(id), content_snapshot TEXT NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', reviewed_by INTEGER REFERENCES users(id), reviewed_at TEXT, review_note TEXT, created TEXT NOT NULL, UNIQUE(post_id,reporter_id));
    CREATE TABLE IF NOT EXISTS weekly_goals(user_id INTEGER NOT NULL REFERENCES users(id), week_start TEXT NOT NULL, target_grams INTEGER NOT NULL CHECK(target_grams>0), created TEXT NOT NULL, PRIMARY KEY(user_id,week_start));
    CREATE TABLE IF NOT EXISTS badges(user_id INTEGER NOT NULL REFERENCES users(id), code TEXT NOT NULL, awarded_at TEXT NOT NULL, PRIMARY KEY(user_id,code));
    CREATE TABLE IF NOT EXISTS challenges(id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, target_grams INTEGER NOT NULL CHECK(target_grams>0), created_by INTEGER NOT NULL REFERENCES users(id), created TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS challenge_members(challenge_id INTEGER NOT NULL REFERENCES challenges(id), user_id INTEGER NOT NULL REFERENCES users(id), joined_at TEXT NOT NULL, PRIMARY KEY(challenge_id,user_id));
    CREATE TABLE IF NOT EXISTS challenge_rewards(challenge_id INTEGER NOT NULL REFERENCES challenges(id), user_id INTEGER NOT NULL REFERENCES users(id), points INTEGER NOT NULL, claimed_at TEXT NOT NULL, PRIMARY KEY(challenge_id,user_id));
  `);
  transaction(db, () => {
    const challengeColumns = new Set(
      db
        .prepare('PRAGMA table_info(challenges)')
        .all()
        .map((c) => c.name),
    );
    if (!challengeColumns.has('reward_points'))
      db.exec(
        'ALTER TABLE challenges ADD COLUMN reward_points INTEGER NOT NULL DEFAULT 0 CHECK(reward_points>=0)',
      );
    const userColumns = new Set(
      db
        .prepare('PRAGMA table_info(users)')
        .all()
        .map((c) => c.name),
    );
    if (!userColumns.has('ranking_enabled'))
      db.exec(
        'ALTER TABLE users ADD COLUMN ranking_enabled INTEGER NOT NULL DEFAULT 1 CHECK(ranking_enabled IN (0,1))',
      );
    const orderColumns = new Set(
      db
        .prepare('PRAGMA table_info(orders)')
        .all()
        .map((c) => c.name),
    );
    for (const [name, type] of [
      ['verified_by', 'INTEGER'],
      ['verified_at', 'TEXT'],
      ['cancelled_at', 'TEXT'],
    ]) {
      if (!orderColumns.has(name)) db.exec(`ALTER TABLE orders ADD COLUMN ${name} ${type}`);
    }
    const columns = new Set(
      db
        .prepare('PRAGMA table_info(trips)')
        .all()
        .map((c) => c.name),
    );
    // Existing trips keep unknown times rather than receiving fabricated timestamps.
    if (!columns.has('started_at')) db.exec('ALTER TABLE trips ADD COLUMN started_at TEXT');
    if (!columns.has('ended_at')) db.exec('ALTER TABLE trips ADD COLUMN ended_at TEXT');
    db.exec(
      'CREATE INDEX IF NOT EXISTS idx_trips_user_period ON trips(user_id,started_at,ended_at)',
    );
  });
}
