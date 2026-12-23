// Plays a trip in Chrome: Earth launch, Moon landing, and a walk. With "return", it also flies back to Earth.
// Usage: node scripts/playthrough.mjs <url> <output folder> [return]
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const [url, output, back] = process.argv.slice(2);
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-webgpu', '--use-angle=metal'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(m.type(), m.text()));
page.on('pageerror', (e) => console.log('pageerror', e.message));
const start = Date.now();
let count = 0;

const send = (name, payload) => page.evaluate(([n, p]) => window.game.bus.send(n, p), [name, payload]);
const until = (expression, seconds = 90) => page.waitForFunction(expression, null, { timeout: seconds * 1000 });
async function shot(name, wait = 0) {
  await page.waitForTimeout(wait);
  const info = await page.evaluate(() => {
    const { state: s } = window.game;
    return `${s.phase} ${s.ship.autopilot} x${s.timeScale.toFixed(0)} h=${(s.environment.altitude / 1000).toFixed(1)}km v=${s.environment.speed.toFixed(0)} ${Object.values(s.environment.alerts).join('/')} crash=${s.ship.crashIndicator}`;
  });
  await page.screenshot({ path: `${output}/${String(count++).padStart(2, '0')}-${name}.png` });
  console.log(`${((Date.now() - start) / 1000).toFixed(0)}s`, name, info);
}

try {
  await page.goto(url);
  await until('window.game && window.game.state.crew.length > 0');
  await shot('crew', 1500);
  await page.evaluate(() => {
    const { state, bus } = window.game;
    const people = [['kid-female', 'Mia'], ['adult-male', 'Leo'], ['teen-female', 'Zoe'], ['baby', 'Sol'], ['kid-male', 'Hugo']];
    bus.send('crewReady', { crew: people.map(([type, name], i) => ({ id: `p${i}`, type, name, country: state.crew[0].country })) });
  });
  await shot('boarding', 4000);
  await until("window.game.state.phase === 'launchpad'");
  await shot('launchpad', 2500);
  await send('action');
  await until("window.game.state.launch.waitingFor === 'ignition'");
  await send('action');
  await shot('liftoff', 6000);
  await send('setTimeScale', { scale: 10 });
  await until("window.game.state.launch.waitingFor === 'separation'");
  await send('action');
  await shot('separation', 700);
  await until("window.game.state.phase === 'space'");
  await shot('orbit', 2500);
  await send('toggleView');
  await shot('cockpit', 2500);
  await send('setTarget', { body: 'moon' });
  await send('setTimeScale', { scale: 1000 });
  await shot('transfer', 6000);
  await until("window.game.state.ship.referenceBody === 'moon' && window.game.state.ship.autopilot === 'orbit'");
  await shot('moon-orbit-cockpit', 1500);
  await send('toggleView');
  await shot('moon-orbit', 2000);
  await send('land');
  await until("window.game.state.phase === 'landing'");
  await until('window.game.state.environment.altitude < 1500');
  await shot('moon-descent');
  await until("window.game.state.phase === 'landed'");
  await shot('moon-landed', 2500);
  await send('exitShip');
  await until("window.game.state.phase === 'surface'");
  await shot('moon-walk', 9000);
  await page.keyboard.down('w');
  await shot('moon-walk-far', 5000);
  await page.keyboard.up('w');
  await send('toggleView');
  await shot('helmet', 2000);
  if (back) {
    await send('toggleView');
    await send('enterShip');
    await until("window.game.state.phase === 'landed'");
    await send('takeOff');
    await shot('moon-takeoff', 5000);
    await send('setTimeScale', { scale: 1000 });
    await until("window.game.state.phase === 'space'");
    await send('setTarget', { body: 'earth' });
    await send('land');
    await until("window.game.state.phase === 'landing'", 120);
    await until('window.game.state.environment.altitude < 70000');
    await shot('reentry');
    await until('window.game.state.environment.altitude < 1500');
    await shot('earth-descent');
    await until("window.game.state.phase === 'landed'");
    await shot('earth-landed', 2500);
  }
} catch (error) {
  console.log('FAILED', error.message.split('\n')[0]);
  await shot('failure');
  process.exitCode = 1;
}
await browser.close();
