// Compatibility boundary for existing callers.
import { captchaTools } from './infrastructure/captcha-image.js';
import { createCaptchaService } from './services/captcha.js';
import { createCaptchaRepository } from './repositories/captcha.js';
import { installCaptchaRoutes } from './http/captcha-routes.js';
export function installCaptcha(app, limiter) {
  return installCaptchaRoutes(
    app,
    createCaptchaService({ repository: createCaptchaRepository(), ...captchaTools }),
    limiter,
  );
}
