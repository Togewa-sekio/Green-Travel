import { fail } from '../domain/errors.js';

export function createCaptchaService({ repository, generate, hash, equal }) {
  const lifetime = 5 * 60 * 1000;
  return {
    issue(previous) {
      repository.removeExpired(Date.now());
      if (previous) repository.remove(previous);
      if (repository.size() >= 1000) fail('capacity', '验证码请求过多，请稍后再试');
      const { id, answer, image } = generate();
      repository.save(id, { digest: hash(answer), expires: Date.now() + lifetime });
      return { id, image, expiresIn: 300 };
    },
    verify(id, value) {
      const challenge = repository.find(id);
      if (id) repository.remove(id);
      const answer = typeof value === 'string' ? value.trim().toUpperCase() : '';
      if (!challenge || challenge.expires <= Date.now() || !equal(hash(answer), challenge.digest))
        fail('invalid', '图片验证码错误或已过期，请换一张后重试');
    },
  };
}
