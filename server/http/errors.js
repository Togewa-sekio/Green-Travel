import { z } from 'zod';
import { BusinessError } from '../domain/errors.js';

const statuses = {
  invalid: 400,
  unauthorized: 401,
  forbidden: 403,
  missing: 404,
  conflict: 409,
  capacity: 429,
};
export function errorHandler(err, _req, res, _next) {
  if (err instanceof BusinessError)
    return res.status(statuses[err.code] || 500).json({ error: err.message });
  if (err instanceof z.ZodError)
    return res.status(400).json({
      error:
        err.issues.find((i) => i.message === '密码必须包含至少一个英文字母')?.message ||
        '输入格式不正确，请检查长度、数字范围和必填项目',
    });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: '请求格式不正确' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: '提交内容过大' });
  if (!err.status) console.error(err);
  res
    .status(err.status || 500)
    .json({ error: err.status ? err.message : '服务器处理失败，请稍后重试' });
}
