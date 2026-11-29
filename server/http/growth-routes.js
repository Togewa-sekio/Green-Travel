import { z } from 'zod';
import { mutation } from './mutations.js';
import { kilograms, challengeSchema } from './schemas.js';

export function installGrowthRoutes(app, services) {
  app.get('/api/growth', (req, res) => res.json(services.growth.read(req.user)));
  mutation(app, services, 'setGoal', '/api/goals', z.object({ targetKg: kilograms }));
  mutation(app, services, 'createChallenge', '/api/admin/challenges', challengeSchema);
  mutation(app, services, 'joinChallenge', '/api/challenges/:id/join', z.object({}));
  mutation(app, services, 'claimChallenge', '/api/challenges/:id/claim', z.object({}));
}
