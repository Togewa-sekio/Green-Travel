import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { installAuthRoutes } from './auth-routes.js';
import { installQueryRoutes, installExportRoutes } from './query-routes.js';
import { installGrowthRoutes } from './growth-routes.js';
import { installModerationRoutes } from './moderation-routes.js';
import { installTravelShopRoutes } from './travel-shop-routes.js';
import { errorHandler } from './errors.js';

export function createHttpApp(services, { networkMode = 'local', demoEnabled = true } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.get('/api/health', (_req, res) =>
    res.set('Cache-Control', 'no-store').json({
      application: 'green-travel',
      status: 'ready',
      version: '1.0.0',
      networkMode,
      demoEnabled,
    }),
  );
  app.use(express.json({ limit: '32kb' }));
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'DENY');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers.origin) {
      let origin;
      try {
        origin = new URL(req.headers.origin).host;
      } catch {
        return res.status(403).json({ error: '请求来源无效' });
      }
      if (origin !== req.headers.host) return res.status(403).json({ error: '不允许跨站操作' });
    }
    next();
  });
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 40,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: '操作太频繁，请稍后再试' },
  });
  const captchaLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: '验证码获取过于频繁，请稍后再试' },
  });
  installAuthRoutes(app, services, { authLimiter, captchaLimiter });
  installQueryRoutes(app, services);
  installGrowthRoutes(app, services);
  installModerationRoutes(app, services);
  installTravelShopRoutes(app, services);
  installExportRoutes(app, services);
  app.use('/api', (_req, res) => res.status(404).json({ error: '接口不存在' }));
  app.use(errorHandler);
  return app;
}
