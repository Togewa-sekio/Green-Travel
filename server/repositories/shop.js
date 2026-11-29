export function createShopRepository(db) {
  return {
    product: (id) => db.prepare('SELECT * FROM products WHERE id=?').get(id),
    products: (includeInactive) =>
      db
        .prepare(`SELECT * FROM products ${includeInactive ? '' : 'WHERE active=1'} ORDER BY id`)
        .all(),
    decreaseStock: (id, quantity) =>
      db
        .prepare('UPDATE products SET stock=stock-?,version=version+1 WHERE id=?')
        .run(quantity, id),
    increaseStock: (id, quantity) =>
      db
        .prepare('UPDATE products SET stock=stock+?,version=version+1 WHERE id=?')
        .run(quantity, id),
    createOrder: (uid, p, quantity, code, created) =>
      db
        .prepare(
          'INSERT INTO orders(user_id,product_id,name,price,quantity,code,created) VALUES(?,?,?,?,?,?,?)',
        )
        .run(uid, p.id, p.name, p.price, quantity, code, created),
    orders: (uid) => db.prepare('SELECT * FROM orders WHERE user_id=? ORDER BY id DESC').all(uid),
    ownedOrder: (id, uid) =>
      db.prepare('SELECT * FROM orders WHERE id=? AND user_id=?').get(id, uid),
    orderByCode: (code) => db.prepare('SELECT * FROM orders WHERE code=?').get(code),
    cancel: (id, time) =>
      db.prepare("UPDATE orders SET status='cancelled',cancelled_at=? WHERE id=?").run(time, id),
    verify: (id, uid, time) =>
      db
        .prepare("UPDATE orders SET status='completed',verified_by=?,verified_at=? WHERE id=?")
        .run(uid, time, id),
    createProduct: (p) =>
      db
        .prepare(
          'INSERT INTO products(name,description,price,stock,category,image,active) VALUES(?,?,?,?,?,?,?)',
        )
        .run(p.name, p.description, p.price, p.stock, p.category, p.image, Number(p.active)),
    updateProduct: (id, p) =>
      db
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
          id,
          p.version,
        ),
    overview: () => ({
      stats: {
        users: db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='user'").get().n,
        trips: db.prepare('SELECT COUNT(*) AS n FROM trips').get().n,
        grams: db.prepare('SELECT COALESCE(SUM(grams),0) AS n FROM trips').get().n,
        pending: db.prepare("SELECT COUNT(*) AS n FROM orders WHERE status='pending'").get().n,
      },
      orders: db
        .prepare(
          'SELECT o.*,u.name AS customer FROM orders o JOIN users u ON u.id=o.user_id ORDER BY o.id DESC LIMIT 200',
        )
        .all(),
    }),
  };
}
