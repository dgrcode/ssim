// Usage: node scripts/space-check.mjs [device pixel ratio]. The dev server must run on port 5181. Prints the lights, the frame rate, and failed requests.
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-webgpu', '--use-angle=metal'] });
const scale = Number(process.argv[2] ?? 1);
for (const query of ['view=noon', 'view=night', 'view=limb', 'view=night&webgl', 'view=night&quality=low']) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: scale });
  page.on('response', (r) => r.status() >= 400 && console.log('failed', r.status(), r.url()));
  await page.goto(`http://localhost:5181/dev/space.html?${query}&hud=0`);
  await page.waitForFunction('window.game', null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  const result = await page.evaluate(async () => {
    const { scene } = window.game;
    const sun = scene.children.find((o) => o.isDirectionalLight);
    let frames = 0;
    const start = performance.now();
    await new Promise((done) => {
      const tick = () => (++frames, performance.now() - start < 3000 ? requestAnimationFrame(tick) : done());
      requestAnimationFrame(tick);
    });
    return { sun: +sun.intensity.toFixed(3), color: sun.color.toArray().map((v) => +v.toFixed(2)), fps: Math.round(frames / 3) };
  });
  console.log(query, JSON.stringify(result));
  await page.close();
}
await browser.close();
