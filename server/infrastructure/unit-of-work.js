import { transaction } from './transaction.js';

// SQLite has one synchronous connection per application. The service chooses
// the boundary; repositories cannot commit or start an independent transaction.
export function createUnitOfWork(db, repositories) {
  return { run: (work) => transaction(db, () => work(repositories)) };
}
