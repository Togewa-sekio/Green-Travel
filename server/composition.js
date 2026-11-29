import { createRepositories } from './repositories/index.js';
import { createUnitOfWork } from './infrastructure/unit-of-work.js';
import { security } from './infrastructure/security.js';
import { captchaTools } from './infrastructure/captcha-image.js';
import { createCaptchaService } from './services/captcha.js';
import { createCaptchaRepository } from './repositories/captcha.js';
import { createAccountService } from './services/accounts.js';
import { createTravelService } from './services/travel.js';
import { createShopService } from './services/shop.js';
import { createGrowthService, awardBadges } from './services/growth.js';
import { createCommunityService } from './services/community.js';
import { createQueryService } from './services/queries.js';
import { createCommandService } from './services/commands.js';

// This is the composition root, not a service locator. All dependencies are
// created once and explicitly injected; no repository opens another database.
export function createServices(db) {
  const repositories = createRepositories(db);
  const unitOfWork = createUnitOfWork(db, repositories);
  const auth = createAccountService({ repositories, security });
  const travel = createTravelService({ awardBadges });
  const shop = createShopService({ orderCode: security.orderCode });
  const growth = createGrowthService({ unitOfWork, repositories });
  const community = createCommunityService();
  const operations = {
    submitTrip: travel.submit,
    checkin: travel.checkin,
    claimAttendance: travel.claimAttendance,
    redeem: shop.redeem,
    cancelOrder: shop.cancel,
    verifyOrder: shop.verify,
    createProduct: shop.createProduct,
    updateProduct: shop.updateProduct,
    updateProfile: auth.updateProfile,
    changePassword: auth.changePassword,
    setRanking: auth.setRanking,
    setGoal: growth.setGoal,
    createChallenge: growth.createChallenge,
    joinChallenge: growth.join,
    claimChallenge: growth.claim,
    publishPost: community.publish,
    deletePost: community.remove,
    likePost: community.like,
    reportPost: community.report,
    reviewReport: community.review,
  };
  return {
    captcha: createCaptchaService({ repository: createCaptchaRepository(), ...captchaTools }),
    auth,
    growth,
    queries: createQueryService(repositories),
    commands: createCommandService({ unitOfWork, operations, digest: security.digest }),
  };
}
