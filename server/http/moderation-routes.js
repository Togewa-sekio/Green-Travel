import { z } from 'zod';
import { mutation } from './mutations.js';

export function installModerationRoutes(app, services) {
  mutation(
    app,
    services,
    'reportPost',
    '/api/posts/:id/report',
    z.object({ reason: z.string().trim().min(3).max(200) }),
  );
  app.get('/api/admin/reports', (req, res) => res.json(services.queries.adminReports(req.user)));
  mutation(
    app,
    services,
    'reviewReport',
    '/api/admin/reports/:id/review',
    z.object({ action: z.enum(['dismiss', 'remove']), note: z.string().trim().min(2).max(200) }),
  );
}
