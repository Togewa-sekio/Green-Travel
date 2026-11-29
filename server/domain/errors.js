export class BusinessError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'BusinessError';
    this.code = code;
  }
}
export function fail(code, message) {
  throw new BusinessError(code, message);
}
export function requireAdmin(actor) {
  if (actor.role !== 'admin') fail('forbidden', '仅管理员可以执行此操作');
}
