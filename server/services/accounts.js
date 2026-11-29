import { fail } from '../domain/errors.js';

export function createAccountService({
  repositories: r,
  security,
  now = () => new Date().toISOString(),
}) {
  function startSession(id) {
    r.sessions.deleteExpired(Date.now());
    const token = security.sessionToken();
    r.sessions.create(security.digest(token), id, Date.now() + 7 * 86400000);
    return token;
  }
  return {
    register(body) {
      if (r.accounts.findByUsername(body.username)) fail('conflict', '账号已被使用');
      const result = r.accounts.create(
        body.username,
        body.name,
        security.hashPassword(body.password),
        now(),
      );
      return { token: startSession(Number(result.lastInsertRowid)) };
    },
    login(body) {
      const user = r.accounts.findByUsername(body.username);
      if (!user || !security.verifyPassword(body.password, user.password))
        fail('unauthorized', '账号或密码不正确');
      return { token: startSession(user.id) };
    },
    logout(token) {
      if (token) r.sessions.remove(security.digest(token));
      return { ok: true };
    },
    currentUser(token) {
      const session = token && r.sessions.findActive(security.digest(token), Date.now());
      return session ? r.accounts.findById(session.user_id) : null;
    },
    updateProfile({ actor, body }, scoped) {
      scoped.accounts.updateProfile(actor.id, body.name, body.gender);
      return { ok: true };
    },
    changePassword({ actor, body }, scoped) {
      if (!security.verifyPassword(body.current, actor.password)) fail('invalid', '原密码不正确');
      scoped.accounts.updatePassword(actor.id, security.hashPassword(body.password));
      scoped.sessions.removeForUser(actor.id);
      return { ok: true };
    },
    setRanking({ actor, body }, scoped) {
      if (actor.role !== 'user') fail('forbidden', '管理员不参与用户排名');
      scoped.accounts.updateRanking(actor.id, body.enabled);
      return { enabled: body.enabled };
    },
  };
}
