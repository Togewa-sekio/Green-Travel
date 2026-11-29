export function addPoints(
  repositories,
  userId,
  amount,
  kind,
  label,
  created = new Date().toISOString(),
) {
  if (amount === 0) return;
  repositories.wallet.increase(userId, amount);
  const balance = repositories.wallet.balance(userId);
  repositories.wallet.append(userId, amount, kind, label, balance, created);
}
