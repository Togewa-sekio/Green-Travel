import { fail, requireAdmin } from '../domain/errors.js';
import { addPoints } from './points.js';

export function createShopService({ orderCode, now = () => new Date().toISOString() }) {
  return {
    redeem({ actor, body }, r) {
      const p = r.shop.product(body.productId);
      if (!p || !p.active) fail('missing', '商品已下架');
      if (p.version !== body.version) fail('conflict', '商品信息已更新，请刷新后再兑换');
      if (p.stock < body.quantity) fail('conflict', '商品库存不足');
      const cost = p.price * body.quantity;
      if (r.wallet.balance(actor.id) < cost) fail('conflict', '积分不足，继续绿色出行吧');
      r.shop.decreaseStock(p.id, body.quantity);
      addPoints(r, actor.id, -cost, 'redeem', `兑换 ${p.name} × ${body.quantity}`);
      const code = orderCode();
      const result = r.shop.createOrder(actor.id, p, body.quantity, code, now());
      return { id: Number(result.lastInsertRowid), code };
    },
    cancel({ actor, params }, r) {
      const o = r.shop.ownedOrder(params.id, actor.id);
      if (!o) fail('missing', '找不到该订单');
      if (o.status !== 'pending') fail('conflict', '仅待核销订单可以取消');
      r.shop.cancel(o.id, now());
      r.audit.append(actor, 'order_cancel', o.id, 'cancelled', now());
      r.shop.increaseStock(o.product_id, o.quantity);
      addPoints(r, actor.id, o.price * o.quantity, 'refund', `退回 ${o.name} 兑换积分`);
      return { ok: true };
    },
    verify({ actor, body }, r) {
      requireAdmin(actor);
      const o = r.shop.orderByCode(body.code.toUpperCase());
      if (!o) fail('missing', '核销码不存在');
      if (o.status !== 'pending') fail('conflict', '该订单已核销或已取消');
      r.shop.verify(o.id, actor.id, now());
      r.audit.append(actor, 'order_verify', o.id, 'completed', now());
      return { ok: true, name: o.name };
    },
    createProduct({ actor, body }, r) {
      requireAdmin(actor);
      r.shop.createProduct(body);
      return { ok: true };
    },
    updateProduct({ actor, body, params }, r) {
      requireAdmin(actor);
      if (!r.shop.updateProduct(params.id, body).changes)
        fail('conflict', '商品已被修改，请刷新后重试');
      return { ok: true };
    },
  };
}
