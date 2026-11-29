export { openDb } from './infrastructure/database.js';
export { transaction } from './infrastructure/transaction.js';
export { hashPassword, verifyPassword } from './infrastructure/password.js';
import { createRepositories } from './repositories/index.js';
import { addPoints as applyPoints } from './services/points.js';
export function addPoints(db, userId, amount, kind, label) {
  return applyPoints(createRepositories(db), userId, amount, kind, label);
}
