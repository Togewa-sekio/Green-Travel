import { randomBytes, randomInt, createHash, timingSafeEqual } from 'node:crypto';
export function generateCaptcha() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const answer = Array.from({ length: 5 }, () => alphabet[randomInt(alphabet.length)]).join('');
  const id = randomBytes(24).toString('hex');
  const noise = Array.from(
    { length: 7 },
    () =>
      `<path d="M${randomInt(180)} ${randomInt(56)} L${randomInt(180)} ${randomInt(56)}" stroke="#9ebcae" fill="none"/>`,
  ).join('');
  const glyphs = [...answer]
    .map(
      (char, i) =>
        `<text x="${15 + i * 32}" y="${37 + randomInt(-4, 5)}" transform="rotate(${randomInt(-15, 16)} ${25 + i * 32} 28)" font-size="29" font-family="sans-serif" font-weight="700" fill="#205f49">${char}</text>`,
    )
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="56" viewBox="0 0 180 56"><rect width="180" height="56" rx="8" fill="#edf5ef"/>${noise}${glyphs}</svg>`;

  return { id, answer, image: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}` };
}
export const captchaTools = {
  generate: generateCaptcha,
  hash: (value) => createHash('sha256').update(value).digest(),
  equal: timingSafeEqual,
};
