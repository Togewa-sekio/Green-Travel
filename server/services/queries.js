import { day, weekStart, MODES, RULES } from '../domain/travel.js';
import { requireAdmin } from '../domain/errors.js';
import { attendance } from './travel.js';

export const profile = (u) => ({
  id: u.id,
  username: u.username,
  name: u.name,
  gender: u.gender,
  role: u.role,
  points: u.points,
  grams: u.grams,
  rankingEnabled: Boolean(u.ranking_enabled),
});
export function createQueryService(r) {
  return {
    state(actor) {
      const uid = actor.id;
      return {
        user: profile(actor),
        today: day(),
        trips: r.travel.list(uid),
        ledger: r.wallet.list(uid),
        products: r.shop.products(actor.role === 'admin'),
        orders: r.shop.orders(uid),
        posts: r.community.posts(uid),
        checkins: r.travel.checkins(uid),
        attendance: attendance(r, uid),
        reports: r.community.ownReports(uid),
        modes: MODES,
        rules: RULES,
      };
    },
    leaderboard(actor, period) {
      const start =
        period === 'week'
          ? weekStart()
          : period === 'month'
            ? `${day().slice(0, 7)}-01`
            : '0000-01-01';
      const rows = r.travel.publicRanking(start, day());
      const mine = r.travel.ownRanking(actor.id, start, day()) || null;
      return {
        rows: rows.map(({ name, grams, rank, id }) => ({
          name,
          grams,
          rank,
          isMe: id === actor.id,
        })),
        mine: mine && { name: mine.name, grams: mine.grams, rank: mine.rank },
        period,
        start,
      };
    },
    adminOverview(actor) {
      requireAdmin(actor);
      return r.shop.overview();
    },
    adminReports(actor) {
      requireAdmin(actor);
      return { reports: r.community.reports(), audit: r.audit.recent() };
    },
    adminExport(actor) {
      requireAdmin(actor);
      return r.accounts.allForExport();
    },
    tripExport(actor) {
      return r.travel.exportRows(actor.id);
    },
  };
}
