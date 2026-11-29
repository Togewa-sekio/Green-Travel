import { BusinessError } from '../domain/errors.js';

export function mutation(app, services, operation, path, schema) {
  app.post(path, (req, res) => {
    const body = schema.parse(req.body);
    const key = req.headers['idempotency-key'];
    if (typeof key !== 'string' || !/^[a-zA-Z0-9_-]{8,100}$/.test(key))
      throw new BusinessError('invalid', '缺少有效的请求标识');
    res.json(
      services.commands.execute(operation, {
        actor: req.user,
        body,
        params: req.params,
        key,
        scope: req.path,
      }),
    );
  });
}
