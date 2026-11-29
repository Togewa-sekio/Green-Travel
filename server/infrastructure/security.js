import { randomBytes, createHash } from 'node:crypto';
import { hashPassword, verifyPassword } from './password.js';
export const security = {
  hashPassword,
  verifyPassword,
  digest: (value) => createHash('sha256').update(value).digest('hex'),
  sessionToken: () => randomBytes(32).toString('hex'),
  orderCode: () => randomBytes(8).toString('hex').toUpperCase(),
};
