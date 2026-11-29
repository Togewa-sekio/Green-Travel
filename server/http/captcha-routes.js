const cookieId = (req) =>
  (req.headers.cookie || '').match(/(?:^|;\s*)green_captcha=([a-f0-9]{48})(?:;|$)/)?.[1];
export function installCaptchaRoutes(app, captcha, limiter) {
  app.get('/api/auth/captcha', limiter, (req, res) => {
    const { id, image, expiresIn } = captcha.issue(cookieId(req));
    res.cookie('green_captcha', id, {
      httpOnly: true,
      sameSite: 'strict',
      maxAge: 5 * 60 * 1000,
      path: '/api/auth',
    });
    res.json({ image, expiresIn });
  });
  return (req, res, next) => {
    res.clearCookie('green_captcha', { path: '/api/auth' });
    captcha.verify(cookieId(req), req.body?.captcha);
    next();
  };
}
