import { z } from 'zod';
import { mutation } from './mutations.js';
import { formatUserCsv, formatTripCsv } from './csv-presenter.js';
import { day } from '../domain/travel.js';

export function installQueryRoutes(app, services) {
  app.get('/api/state', (req, res) => res.json(services.queries.state(req.user)));
  app.get('/api/leaderboard', (req, res) => {
    const period = z.enum(['week', 'month', 'all']).parse(req.query.period || 'week');
    res.json(services.queries.leaderboard(req.user, period));
  });
  mutation(
    app,
    services,
    'setRanking',
    '/api/ranking-preference',
    z.object({ enabled: z.boolean() }),
  );
}
export function installExportRoutes(app, services) {
  app.get('/api/admin/users/export', (req, res) => {
    const csv = formatUserCsv(services.queries.adminExport(req.user));
    res
      .set('Content-Type', 'text/csv; charset=utf-8')
      .set('Content-Disposition', `attachment; filename="green-travel-users-${day()}.csv"`)
      .send(csv);
  });
  app.get('/api/admin/overview', (req, res) => res.json(services.queries.adminOverview(req.user)));
  app.get('/api/export', (req, res) => {
    const csv = formatTripCsv(services.queries.tripExport(req.user));
    res
      .set('Content-Type', 'text/csv; charset=utf-8')
      .set('Content-Disposition', 'attachment; filename="green-travel.csv"')
      .send(csv);
  });
}
