import { createAccountRepository, createSessionRepository } from './accounts.js';
import { createTravelRepository } from './travel.js';
import { createWalletRepository, createRequestRepository } from './wallet.js';
import { createShopRepository } from './shop.js';
import { createCommunityRepository, createAuditRepository } from './community.js';
import { createGrowthRepository } from './growth.js';

// Every repository in a scope closes over exactly the same SQLite connection.
export function createRepositories(db) {
  return {
    accounts: createAccountRepository(db),
    sessions: createSessionRepository(db),
    travel: createTravelRepository(db),
    wallet: createWalletRepository(db),
    requests: createRequestRepository(db),
    shop: createShopRepository(db),
    community: createCommunityRepository(db),
    audit: createAuditRepository(db),
    growth: createGrowthRepository(db),
  };
}
