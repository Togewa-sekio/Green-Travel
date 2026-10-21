import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { randomBytes, createHash } from 'node:crypto';
import { z } from 'zod';
import { addPoints, hashPassword, verifyPassword, transaction } from './db.js';
import { day, shiftDay, weekStart, estimate, MODES, RULES, attendancePeriods } from './domain.js';

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => {
  throw new ApiError(status, message);
};
const now = () => new Date().toISOString();
const digest = (value) => createHash('sha256').update(value).digest('hex');
const profile = (u) => ({
  id: u.id,
  username: u.username,
  name: u.name,
  gender: u.gender,
  role: u.role,
  points: u.points,
  grams: u.grams,
});
const usernameSchema = z.string().regex(/^[a-zA-Z0-9_]{3,24}$/);
const passwordSchema = z.string().min(8).max(128);
const productSchema = z.object({
  name: z.string().trim().min(1).max(40),
  description: z.string().trim().max(120),
  price: z.number().int().min(1).max(100000),
  stock: z.number().int().min(0).max(100000),
  category: z.enum(['生活好物', '学习办公', '出行装备']),
  image: z.enum([
    'photo-1602143407151-7111542de6e8',
    'photo-1531346878377-a5be20888e57',
    'photo-1590874103328-eac38a683ce7',
    'photo-1576435728678-68d0fbf94e91',
  ]),
  active: z.boolean(),
});

export function createApp(db, { networkMode = 'local' } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.get('/api/health', (_req, res) =>
    res
      .set('Cache-Control', 'no-store')
      .json({ application: 'green-travel', status: 'ready', version: '1.0.0', networkMode }),
  );
  app.use(express.json({ limit: '32kb' }));
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'DENY');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers.origin) {
      let origin;
      try {
        origin = new URL(req.headers.origin).host;
      } catch {
        return res.status(403).json({ error: '请求来源无效' });
      }
      if (origin !== req.headers.host) return res.status(403).json({ error: '不允许跨站操作' });
    }
    next();
  });
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 40,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: '操作太频繁，请稍后再试' },
  });
  const login = (res, id) => {
    db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now());
    const token = randomBytes(32).toString('hex');
    db.prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)').run(
      digest(token),
      id,
      Date.now() + 7 * 86400000,
    );
    res.cookie('green_session', token, {
      httpOnly: true,
      sameSite: 'strict',
      maxAge: 7 * 86400000,
      path: '/',
    });
  };
  app.post('/api/auth/register', authLimiter, (req, res) => {
    const body = z
      .object({
        username: usernameSchema,
        password: passwordSchema,
        name: z.string().trim().min(1).max(20),
      })
      .parse(req.body);
    if (db.prepare('SELECT id FROM users WHERE username=?').get(body.username))
      fail(409, '账号已被使用');
    const result = db
      .prepare('INSERT INTO users(username,name,password,created) VALUES(?,?,?,?)')
      .run(body.username, body.name, hashPassword(body.password), now());
    login(res, Number(result.lastInsertRowid));
    res.status(201).json({ ok: true });
  });
  app.post('/api/auth/login', authLimiter, (req, res) => {
    const { username, password } = z
      .object({ username: usernameSchema, password: passwordSchema })
      .parse(req.body);
    const user = db.prepare('SELECT * FROM users WHERE username=?').get(username);
    if (!user || !verifyPassword(password, user.password)) fail(401, '账号或密码不正确');
    login(res, user.id);
    res.json({ ok: true });
  });
  app.post('/api/auth/logout', (req, res) => {
    const token = /(?:^|;\s*)green_session=([^;]+)/.exec(req.headers.cookie || '')?.[1];
    if (token) db.prepare('DELETE FROM sessions WHERE token=?').run(digest(token));
    res.clearCookie('green_session', { path: '/' });
    res.json({ ok: true });
  });
  app.use('/api', (req, res, next) => {
    const token = /(?:^|;\s*)green_session=([^;]+)/.exec(req.headers.cookie || '')?.[1];
    const session =
      token &&
      db
        .prepare('SELECT user_id FROM sessions WHERE token=? AND expires>?')
        .get(digest(token), Date.now());
    if (!session) return res.status(401).json({ error: '请先登录' });
    req.user = db.prepare('SELECT * FROM users WHERE id=?').get(session.user_id);
    next();
  });
  function mutation(path, schema, fn) {
    app.post(path, (req, res) => {
      const body = schema.parse(req.body);
      const key = req.headers['idempotency-key'];
      if (typeof key !== 'string' || !/^[a-zA-Z0-9_-]{8,100}$/.test(key))
        fail(400, '缺少有效的请求标识');
      const fingerprint = digest(`${req.path}:${JSON.stringify(body)}`);
      const result = transaction(db, () => {
        const previous = db
          .prepare('SELECT * FROM requests WHERE user_id=? AND key=?')
          .get(req.user.id, key);
        if (previous) {
          if (previous.fingerprint !== fingerprint)
            fail(409, '请求标识已用于其他操作，请刷新后重试');
          return JSON.parse(previous.result);
        }
        const result = fn(req, body);
        db.prepare('INSERT INTO requests(user_id,key,fingerprint,result) VALUES(?,?,?,?)').run(
          req.user.id,
          key,
          fingerprint,
          JSON.stringify(result),
        );
        return result;
      });
      res.json(result);
    });
  }
  const admin = (req) => {
    if (req.user.role !== 'admin') fail(403, '仅管理员可以执行此操作');
  };
  const attendance = (uid) =>
    attendancePeriods().map((p) => {
      const count = db
        .prepare(
          'SELECT COUNT(DISTINCT date) AS n FROM trips WHERE user_id=? AND date BETWEEN ? AND ?',
        )
        .get(uid, p.start, p.end).n;
      const days = Math.round((new Date(p.end) - new Date(p.start)) / 86400000) + 1;
      return {
        ...p,
        count,
        days,
        claimed: !!db
          .prepare('SELECT 1 FROM rewards WHERE user_id=? AND kind=? AND start=?')
          .get(uid, p.kind, p.start),
        eligible: count === days,
      };
    });
  app.get('/api/state', (req, res) => {
    const uid = req.user.id;
    const trips = db
      .prepare('SELECT * FROM trips WHERE user_id=? ORDER BY date DESC,id DESC')
      .all(uid);
    const ledger = db.prepare('SELECT * FROM ledger WHERE user_id=? ORDER BY id DESC').all(uid);
    const products = db
      .prepare(
        `SELECT * FROM products ${req.user.role === 'admin' ? '' : 'WHERE active=1'} ORDER BY id`,
      )
      .all();
    const orders = db.prepare('SELECT * FROM orders WHERE user_id=? ORDER BY id DESC').all(uid);
    const posts = db
      .prepare(
        'SELECT p.*,u.name,u.username,(SELECT COUNT(*) FROM likes WHERE post_id=p.id) AS likes,EXISTS(SELECT 1 FROM likes WHERE post_id=p.id AND user_id=?) AS liked FROM posts p JOIN users u ON u.id=p.user_id ORDER BY p.id DESC LIMIT 100',
      )
      .all(uid);
    const checkins = db
      .prepare('SELECT date FROM checkins WHERE user_id=? ORDER BY date DESC')
      .all(uid)
      .map((x) => x.date);
    res.json({
      user: profile(req.user),
      today: day(),
      trips,
      ledger,
      products,
      orders,
      posts,
      checkins,
      attendance: attendance(uid),
      modes: MODES,
      rules: RULES,
    });
  });
  app.get('/api/leaderboard', (req, res) => {
    const period = z.enum(['week', 'month', 'all']).parse(req.query.period || 'week');
    const start =
      period === 'week'
        ? weekStart()
        : period === 'month'
          ? `${day().slice(0, 7)}-01`
          : '0000-01-01';
    const rankedQuery = `WITH totals AS (SELECT u.id,u.name,u.username,COALESCE(SUM(t.grams),0) AS grams,COALESCE(SUM(t.km),0) AS km,COUNT(t.id) AS trips FROM users u LEFT JOIN trips t ON t.user_id=u.id AND t.date BETWEEN ? AND ? WHERE u.role='user' GROUP BY u.id), ranked AS (SELECT *,RANK() OVER (ORDER BY grams DESC) AS rank FROM totals)`;
    const rows = db
      .prepare(`${rankedQuery} SELECT * FROM ranked ORDER BY grams DESC,id LIMIT 100`)
      .all(start, day());
    const mine =
      db.prepare(`${rankedQuery} SELECT * FROM ranked WHERE id=?`).get(start, day(), req.user.id) ||
      null;
    res.json({ rows, mine, period, start });
  });
  mutation(
    '/api/trips',
    z.object({
      mode: z.enum(MODES.map((x) => x.id)),
      km: z
        .number()
        .positive()
        .max(200)
        .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 0.00001),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }),
    (req, body) => {
      if (
        Number.isNaN(Date.parse(`${body.date}T00:00:00Z`)) ||
        new Date(`${body.date}T00:00:00Z`).toISOString().slice(0, 10) !== body.date ||
        body.date > day() ||
        body.date < shiftDay(day(), -7)
      )
        fail(400, '只能提交今天及过去 7 天内的出行');
      if (
        db
          .prepare('SELECT id FROM trips WHERE user_id=? AND mode=? AND km=? AND date=?')
          .get(req.user.id, body.mode, body.km, body.date)
      )
        fail(409, '这条出行已提交，请勿重复录入');
      const { grams, points: raw } = estimate(body.mode, body.km);
      if (grams <= 0) fail(400, '里程过小，尚未产生可记录的减排量');
      const used = db
        .prepare('SELECT COALESCE(SUM(points),0) AS n FROM trips WHERE user_id=? AND date=?')
        .get(req.user.id, body.date).n;
      const points = Math.max(0, Math.min(raw, RULES.dailyCap - used));
      const result = db
        .prepare(
          'INSERT INTO trips(user_id,mode,km,date,grams,points,created) VALUES(?,?,?,?,?,?,?)',
        )
        .run(req.user.id, body.mode, body.km, body.date, grams, points, now());
      db.prepare('UPDATE users SET grams=grams+? WHERE id=?').run(grams, req.user.id);
      addPoints(
        db,
        req.user.id,
        points,
        'travel',
        `${MODES.find((m) => m.id === body.mode).name} ${body.km} km`,
      );
      return { id: Number(result.lastInsertRowid), grams, points, capped: points < raw };
    },
  );
  mutation('/api/checkin', z.object({}), (req) => {
    if (db.prepare('SELECT 1 FROM checkins WHERE user_id=? AND date=?').get(req.user.id, day()))
      fail(409, '今天已经签到啦');
    db.prepare('INSERT INTO checkins(user_id,date) VALUES(?,?)').run(req.user.id, day());
    addPoints(db, req.user.id, RULES.checkin, 'checkin', '每日签到');
    return { points: RULES.checkin };
  });
  mutation('/api/rewards', z.object({ kind: z.enum(['weekly', 'monthly']) }), (req, body) => {
    const p = attendance(req.user.id).find((x) => x.kind === body.kind);
    if (!p.eligible || p.claimed) fail(409, '未达到全勤条件或奖励已领取');
    db.prepare('INSERT INTO rewards(user_id,kind,start) VALUES(?,?,?)').run(
      req.user.id,
      p.kind,
      p.start,
    );
    addPoints(
      db,
      req.user.id,
      p.reward,
      'reward',
      p.kind === 'weekly' ? '周出行全勤奖励' : '月出行全勤奖励',
    );
    return { points: p.reward };
  });
  mutation(
    '/api/orders',
    z.object({
      productId: z.number().int().positive(),
      quantity: z.number().int().min(1).max(20),
      version: z.number().int().positive(),
    }),
    (req, body) => {
      const p = db.prepare('SELECT * FROM products WHERE id=?').get(body.productId);
      if (!p || !p.active) fail(404, '商品已下架');
      if (p.version !== body.version) fail(409, '商品信息已更新，请刷新后再兑换');
      if (p.stock < body.quantity) fail(409, '商品库存不足');
      const cost = p.price * body.quantity;
      const u = db.prepare('SELECT points FROM users WHERE id=?').get(req.user.id);
      if (u.points < cost) fail(409, '积分不足，继续绿色出行吧');
      db.prepare('UPDATE products SET stock=stock-?,version=version+1 WHERE id=?').run(
        body.quantity,
        p.id,
      );
      addPoints(db, req.user.id, -cost, 'redeem', `兑换 ${p.name} × ${body.quantity}`);
      const code = randomBytes(8).toString('hex').toUpperCase();
      const result = db
        .prepare(
          'INSERT INTO orders(user_id,product_id,name,price,quantity,code,created) VALUES(?,?,?,?,?,?,?)',
        )
        .run(req.user.id, p.id, p.name, p.price, body.quantity, code, now());
      return { id: Number(result.lastInsertRowid), code };
    },
  );
  mutation('/api/orders/:id/cancel', z.object({}), (req) => {
    const o = db
      .prepare('SELECT * FROM orders WHERE id=? AND user_id=?')
      .get(req.params.id, req.user.id);
    if (!o) fail(404, '找不到该订单');
    if (o.status !== 'pending') fail(409, '仅待核销订单可以取消');
    db.prepare("UPDATE orders SET status='cancelled' WHERE id=?").run(o.id);
    db.prepare('UPDATE products SET stock=stock+?,version=version+1 WHERE id=?').run(
      o.quantity,
      o.product_id,
    );
    addPoints(db, req.user.id, o.price * o.quantity, 'refund', `退回 ${o.name} 兑换积分`);
    return { ok: true };
  });
  mutation('/api/posts', z.object({ content: z.string().trim().min(1).max(500) }), (req, body) => {
    const result = db
      .prepare('INSERT INTO posts(user_id,content,created) VALUES(?,?,?)')
      .run(req.user.id, body.content, now());
    return { id: Number(result.lastInsertRowid) };
  });
  mutation('/api/posts/:id/delete', z.object({}), (req) => {
    const p = db.prepare('SELECT * FROM posts WHERE id=?').get(req.params.id);
    if (!p) fail(404, '动态已不存在');
    if (p.user_id !== req.user.id && req.user.role !== 'admin') fail(403, '只能删除自己的动态');
    db.prepare('DELETE FROM posts WHERE id=?').run(p.id);
    return { ok: true };
  });
  mutation('/api/posts/:id/like', z.object({ liked: z.boolean() }), (req, body) => {
    if (!db.prepare('SELECT id FROM posts WHERE id=?').get(req.params.id))
      fail(404, '动态已不存在');
    if (body.liked)
      db.prepare('INSERT OR IGNORE INTO likes(user_id,post_id) VALUES(?,?)').run(
        req.user.id,
        req.params.id,
      );
    else
      db.prepare('DELETE FROM likes WHERE user_id=? AND post_id=?').run(req.user.id, req.params.id);
    return { ok: true };
  });
  mutation(
    '/api/profile',
    z.object({
      name: z.string().trim().min(1).max(20),
      gender: z.enum(['未设置', '男', '女', '其他']),
    }),
    (req, body) => {
      db.prepare('UPDATE users SET name=?,gender=? WHERE id=?').run(
        body.name,
        body.gender,
        req.user.id,
      );
      return { ok: true };
    },
  );
  mutation(
    '/api/password',
    z.object({ current: passwordSchema, password: passwordSchema }),
    (req, body) => {
      if (!verifyPassword(body.current, req.user.password)) fail(400, '原密码不正确');
      db.prepare('UPDATE users SET password=? WHERE id=?').run(
        hashPassword(body.password),
        req.user.id,
      );
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(req.user.id);
      return { ok: true };
    },
  );
  mutation('/api/admin/products', productSchema, (req, body) => {
    admin(req);
    const p = body;
    db.prepare(
      'INSERT INTO products(name,description,price,stock,category,image,active) VALUES(?,?,?,?,?,?,?)',
    ).run(p.name, p.description, p.price, p.stock, p.category, p.image, Number(p.active));
    return { ok: true };
  });
  mutation(
    '/api/admin/products/:id',
    productSchema.extend({ version: z.number().int().positive() }),
    (req, p) => {
      admin(req);
      const result = db
        .prepare(
          'UPDATE products SET name=?,description=?,price=?,stock=?,category=?,image=?,active=?,version=version+1 WHERE id=? AND version=?',
        )
        .run(
          p.name,
          p.description,
          p.price,
          p.stock,
          p.category,
          p.image,
          Number(p.active),
          req.params.id,
          p.version,
        );
      if (!result.changes) fail(409, '商品已被修改，请刷新后重试');
      return { ok: true };
    },
  );
  app.get('/api/admin/overview', (req, res) => {
    admin(req);
    const stats = {
      users: db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='user'").get().n,
      trips: db.prepare('SELECT COUNT(*) AS n FROM trips').get().n,
      grams: db.prepare('SELECT COALESCE(SUM(grams),0) AS n FROM trips').get().n,
      pending: db.prepare("SELECT COUNT(*) AS n FROM orders WHERE status='pending'").get().n,
    };
    const orders = db
      .prepare(
        'SELECT o.*,u.name AS customer FROM orders o JOIN users u ON u.id=o.user_id ORDER BY o.id DESC LIMIT 200',
      )
      .all();
    res.json({ stats, orders });
  });
  mutation(
    '/api/admin/verify',
    z.object({ code: z.string().trim().min(1).max(32) }),
    (req, body) => {
      admin(req);
      const o = db.prepare('SELECT * FROM orders WHERE code=?').get(body.code.toUpperCase());
      if (!o) fail(404, '核销码不存在');
      if (o.status !== 'pending') fail(409, '该订单已核销或已取消');
      db.prepare("UPDATE orders SET status='completed' WHERE id=?").run(o.id);
      return { ok: true, name: o.name };
    },
  );
  app.get('/api/export', (req, res) => {
    const rows = db
      .prepare('SELECT date,mode,km,grams,points FROM trips WHERE user_id=? ORDER BY date DESC')
      .all(req.user.id);
    const csv =
      '\uFEFF日期,出行方式,里程(km),减排量(kgCO2e),积分\r\n' +
      rows
        .map(
          (r) =>
            `${r.date},${MODES.find((m) => m.id === r.mode).name},${r.km},${(r.grams / 1000).toFixed(3)},${r.points}`,
        )
        .join('\r\n');
    res
      .set('Content-Type', 'text/csv; charset=utf-8')
      .set('Content-Disposition', 'attachment; filename="green-travel.csv"')
      .send(csv);
  });
  app.use('/api', (_req, res) => res.status(404).json({ error: '接口不存在' }));
  app.use((err, _req, res, _next) => {
    if (err instanceof z.ZodError)
      return res.status(400).json({ error: '输入格式不正确，请检查长度、数字范围和必填项目' });
    if (err.type === 'entity.parse.failed')
      return res.status(400).json({ error: '请求格式不正确' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: '提交内容过大' });
    if (!err.status) console.error(err);
    res
      .status(err.status || 500)
      .json({ error: err.status ? err.message : '服务器处理失败，请稍后重试' });
  });
  return app;
}
