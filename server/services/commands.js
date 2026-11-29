import { fail } from '../domain/errors.js';

export function createCommandService({ unitOfWork, operations, digest }) {
  return {
    execute(operation, input) {
      const { actor, key, scope, body } = input;
      const fingerprint = digest(`${scope}:${JSON.stringify(body)}`);
      return unitOfWork.run((repositories) => {
        const previous = repositories.requests.find(actor.id, key);
        if (previous) {
          if (previous.fingerprint !== fingerprint)
            fail('conflict', '请求标识已用于其他操作，请刷新后重试');
          return JSON.parse(previous.result);
        }
        const result = operations[operation](input, repositories);
        repositories.requests.save(actor.id, key, fingerprint, JSON.stringify(result));
        return result;
      });
    },
  };
}
