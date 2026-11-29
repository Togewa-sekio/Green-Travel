// Test harness reads SVG glyphs to automate filling the image. The production
// API never exposes a separate answer field or a verification bypass.
export function readCaptcha(image) {
  const svg = Buffer.from(image.split(',')[1], 'base64').toString('utf8');
  return [...svg.matchAll(/<text\b[^>]*>([A-Z2-9])<\/text>/g)].map((m) => m[1]).join('');
}
export async function captchaBody(agent, body) {
  const response = await agent.get('/api/auth/captcha').expect(200);
  return { ...body, captcha: readCaptcha(response.body.image) };
}
export async function login(agent, body, status = 200) {
  const values = await captchaBody(agent, body);
  return agent.post('/api/auth/login').send(values).expect(status);
}
