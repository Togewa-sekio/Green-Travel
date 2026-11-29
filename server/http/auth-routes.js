import { registrationSchema, loginSchema } from './schemas.js';
import { installCaptchaRoutes } from './captcha-routes.js';

const sessionToken = (req) =>
  (req.headers.cookie || '').match(/(?:^|;\s*)green_session=([^;]+)/)?.[1];
function sessionCookie(res, token) {
  res.cookie('green_session', token, {
    httpOnly: true,
    sameSite: 'strict',
    maxAge: 7 * 86400000,
    path: '/',
  });
}
export function installAuthRoutes(app, services, { authLimiter, captchaLimiter }) {
  const verifyCaptcha = installCaptchaRoutes(app, services.captcha, captchaLimiter);
  app.post('/api/auth/register', authLimiter, (req, res) => {
    const body = registrationSchema.parse(req.body);
    const { token } = services.auth.register(body);
    sessionCookie(res, token);
    res.status(201).json({ ok: true });
  });
  app.post('/api/auth/login', authLimiter, verifyCaptcha, (req, res) => {
    const body = loginSchema.parse(req.body);
    const { token } = services.auth.login(body);
    sessionCookie(res, token);
    res.json({ ok: true });
  });
  app.post('/api/auth/logout', (req, res) => {
    const result = services.auth.logout(sessionToken(req));
    res.clearCookie('green_session', { path: '/' });
    res.json(result);
  });
  app.use('/api', (req, res, next) => {
    const user = services.auth.currentUser(sessionToken(req));
    if (!user) return res.status(401).json({ error: '请先登录' });
    req.user = user;
    next();
  });
}
