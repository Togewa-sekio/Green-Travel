// Intentionally process-local, as before. It is not persisted to SQLite.
export function createCaptchaRepository() {
  const challenges = new Map();
  return {
    removeExpired(cutoff) {
      for (const [id, value] of challenges) if (value.expires <= cutoff) challenges.delete(id);
    },
    remove: (id) => challenges.delete(id),
    find: (id) => challenges.get(id),
    size: () => challenges.size,
    save: (id, value) => challenges.set(id, value),
  };
}
