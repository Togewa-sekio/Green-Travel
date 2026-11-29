// Legacy boundary adapter; new services receive a plain actor, never req/res.
import { createRepositories } from './repositories/index.js';
import { createServices } from './composition.js';
import { installModerationRoutes } from './http/moderation-routes.js';
export function audit(db, { user }, action, targetId, result) {
  return createRepositories(db).audit.append(
    user,
    action,
    targetId,
    result,
    new Date().toISOString(),
  );
}
export function installModeration(app, db) {
  installModerationRoutes(app, createServices(db));
}
