// Usage: node scripts/shot.mjs <url> <output.png> [waitMs] [javascript to run before the wait]
import { chromium } from 'playwright-core';

const [url, output, wait = '4000', script] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-webgpu', '--use-angle=metal'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(m.type(), m.text()));
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(url);
await page.waitForFunction('window.game', null, { timeout: 60000 });
if (script) await page.evaluate(script);
await page.waitForTimeout(Number(wait));
await page.screenshot({ path: output });
await browser.close();
