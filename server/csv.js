const FORMULA_PREFIX = /^[\s\u0000-\u001f]*[=+\-@]/u;
const NEEDS_QUOTES = /[",\r\n]/;

export function csvCell(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  let text = String(value ?? '');
  // Quoting alone does not stop spreadsheets from executing formulas.
  if (FORMULA_PREFIX.test(text) || /^[\t\r\n]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

// Keeps structured exports readable: only quote cells that would break the row.
export function looseCsvCell(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  const text = String(value ?? '');
  const guarded = FORMULA_PREFIX.test(text) || /^[\t\r\n]/.test(text) ? `'${text}` : text;
  return NEEDS_QUOTES.test(text) ? `"${guarded.replaceAll('"', '""')}"` : guarded;
}

export function toCsv(rows) {
  return '\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function toLooseCsv(rows) {
  return '\uFEFF' + rows.map((row) => row.map(looseCsvCell).join(',')).join('\r\n') + '\r\n';
}
