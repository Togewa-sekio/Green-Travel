// Compatibility adapter; the application assembles these dependencies once.
import { createRepositories } from './repositories/index.js';
import { awardBadges as grant } from './services/growth.js';
import { createServices } from './composition.js';
import { installGrowthRoutes } from './http/growth-routes.js';
export { BADGES } from './domain/growth.js';
export function awardBadges(db, userId) {
  return grant(createRepositories(db), userId);
}
export function installGrowth(app, db) {
  installGrowthRoutes(app, createServices(db));
}
