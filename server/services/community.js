import { fail, requireAdmin } from '../domain/errors.js';

export function createCommunityService({ now = () => new Date().toISOString() } = {}) {
  return {
    publish({ actor, body }, r) {
      const result = r.community.createPost(actor.id, body.content, now());
      return { id: Number(result.lastInsertRowid) };
    },
    remove({ actor, params }, r) {
      const p = r.community.post(params.id);
      if (!p) fail('missing', '动态已不存在');
      if (p.user_id !== actor.id && actor.role !== 'admin') fail('forbidden', '只能删除自己的动态');
      if (actor.role === 'admin') r.audit.append(actor, 'post_delete', p.id, 'removed', now());
      r.community.deletePost(p.id);
      return { ok: true };
    },
    like({ actor, body, params }, r) {
      if (!r.community.post(params.id)) fail('missing', '动态已不存在');
      if (body.liked) r.community.like(actor.id, params.id);
      else r.community.unlike(actor.id, params.id);
      return { ok: true };
    },
    report({ actor, body, params }, r) {
      const post = r.community.post(params.id);
      if (!post) fail('missing', '动态已不存在');
      if (post.user_id === actor.id) fail('invalid', '不能举报自己的动态');
      if (r.community.existingReport(post.id, actor.id))
        fail('conflict', '你已举报该动态，请等待管理员审核');
      const result = r.community.createReport(post.id, actor.id, post.content, body.reason, now());
      return { id: Number(result.lastInsertRowid) };
    },
    review({ actor, body, params }, r) {
      requireAdmin(actor);
      const report = r.community.report(params.id);
      if (!report) fail('missing', '举报记录不存在');
      if (report.status !== 'pending') fail('conflict', '该举报已经处理');
      const post = r.community.post(report.post_id);
      let status = body.action === 'dismiss' ? 'dismissed' : 'removed';
      if (body.action === 'remove') {
        if (post) r.community.deletePost(post.id);
        else status = 'unavailable';
      }
      r.community.review(report.id, status, actor.id, now(), body.note);
      r.audit.append(actor, 'report_review', report.id, `${status}：${body.note}`, now());
      return { ok: true, status };
    },
  };
}
