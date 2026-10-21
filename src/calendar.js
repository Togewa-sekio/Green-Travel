export function shiftMonth(month, offset) {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

export function monthDays(month) {
  const first = `${month}-01`;
  const offset = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const end = new Date(`${shiftMonth(month, 1)}-01T00:00:00Z`);
  end.setUTCDate(0);
  const days = end.getUTCDate();
  return Array.from({ length: 42 }, (_, index) => {
    const n = index - offset + 1;
    return n > 0 && n <= days ? `${month}-${String(n).padStart(2, '0')}` : null;
  });
}
