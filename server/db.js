import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { day, estimate, MODES } from './domain.js';

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}
export function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(Buffer.from(hash, 'hex'), scryptSync(password, salt, 64));
}
export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
export function openDb(file, seed = true) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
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
  if (seed && !db.prepare('SELECT id FROM users LIMIT 1').get()) seedDb(db);
  return db;
}
export function addPoints(db, userId, amount, kind, label) {
  db.prepare('UPDATE users SET points=points+? WHERE id=?').run(amount, userId);
  const { points } = db.prepare('SELECT points FROM users WHERE id=?').get(userId);
  db.prepare(
    'INSERT INTO ledger(user_id,kind,label,amount,balance,created) VALUES(?,?,?,?,?,?)',
  ).run(userId, kind, label, amount, points, new Date().toISOString());
}
function seedDb(db) {
  transaction(db, () => {
    const people = [
      ['demo', '林小满', 'user'],
      ['admin', '运营管理员', 'admin'],
      ['xiaoyu', '陈小雨', 'user'],
      ['zhou', '周远', 'user'],
      ['sunny', '许晴', 'user'],
      ['chen', '陈一诺', 'user'],
    ];
    for (const [username, name, role] of people)
      db.prepare('INSERT INTO users(username,name,role,password,created) VALUES(?,?,?,?,?)').run(
        username,
        name,
        role,
        hashPassword('Green2026!'),
        new Date().toISOString(),
      );
    for (const id of [1, 3, 4, 5, 6]) {
      for (let i = 19; i >= 1; i--) {
        if ((i + id) % 5 === 0) continue;
        const mode = MODES[(i + id) % MODES.length];
        const km = Math.round((2 + ((i * id * 17) % 100) / 10) * 100) / 100;
        const { grams, points } = estimate(mode.id, km);
        const date = day(-i);
        const created = `${date}T00:30:00.000Z`;
        db.prepare(
          'INSERT INTO trips(user_id,mode,km,date,grams,points,created) VALUES(?,?,?,?,?,?,?)',
        ).run(id, mode.id, km, date, grams, points, created);
        db.prepare('UPDATE users SET grams=grams+?,points=points+? WHERE id=?').run(
          grams,
          points,
          id,
        );
        const balance = db.prepare('SELECT points FROM users WHERE id=?').get(id).points;
        db.prepare(
          'INSERT INTO ledger(user_id,kind,label,amount,balance,created) VALUES(?,?,?,?,?,?)',
        ).run(id, 'travel', `${mode.name} ${km} km`, points, balance, created);
      }
    }
    const products = [
      [
        '随行保温杯',
        '轻装出发，让环保成为日常。',
        240,
        5,
        'photo-1602143407151-7111542de6e8',
        '生活好物',
      ],
      [
        '再生纸笔记本',
        '记录每一份绿色灵感。',
        60,
        20,
        'photo-1531346878377-a5be20888e57',
        '学习办公',
      ],
      [
        '编织随行包',
        '轻便收纳，把日常好好装进包里。',
        120,
        0,
        'photo-1590874103328-eac38a683ce7',
        '生活好物',
      ],
      [
        '骑行主题明信片',
        '将这张骑行影像，留给下一段旅程。',
        40,
        30,
        'photo-1576435728678-68d0fbf94e91',
        '学习办公',
      ],
    ];
    for (const p of products)
      db.prepare(
        'INSERT INTO products(name,description,price,stock,image,category) VALUES(?,?,?,?,?,?)',
      ).run(...p);
    db.prepare('INSERT INTO posts(user_id,content,created) VALUES(?,?,?)').run(
      3,
      '今天试着提前一站下公交，沿着河边走回家。原来通勤路上，也有这么好的风景。🌿',
      new Date(Date.now() - 3600000).toISOString(),
    );
    db.prepare('INSERT INTO posts(user_id,content,created) VALUES(?,?,?)').run(
      4,
      '骑行第 12 天！从不想出门到期待清晨的风，一点点改变真的会发生。',
      new Date(Date.now() - 7200000).toISOString(),
    );
  });
}
