/* TrendLab — UI-path check: upload the test dance video into the puppet's
   trend mode and into Copy-Cam, confirm the pose engine engages. */
const puppeteer = require('/home/hatch/workspace/demo-video/node_modules/puppeteer');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({
    headless: 'new', protocolTimeout: 300000,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--ignore-certificate-errors',
      '--proxy-server=http://127.0.0.1:18080',
      '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
      '--autoplay-policy=no-user-gesture-required'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 430, height: 932, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 160)));
  await page.goto('http://127.0.0.1:8907/site/', { waitUntil: 'networkidle2', timeout: 60000 });
  await sleep(1000);

  /* puppet trend mode via the real file input */
  await page.click('#srcVideo');
  const [chooser] = await Promise.all([
    page.waitForFileChooser({ timeout: 15000 }),
    page.click('#btnPupTrend'),
  ]);
  await chooser.accept(['/home/hatch/workspace/trend-lab/test-dance.mp4']);
  let status = '';
  for (let i = 0; i < 30; i++) {
    await sleep(2000);
    status = await page.evaluate(() => document.getElementById('poseStatus').textContent);
    if (/Pose engine ready|couldn't load/.test(status)) break;
  }
  console.log('pose status:', status);
  const vidState = await page.evaluate(() => {
    const v = document.getElementById('pupVideo');
    return { ready: v.readyState, paused: v.paused, dur: v.duration };
  });
  console.log('trend video state:', JSON.stringify(vidState));
  await sleep(1500);
  await page.screenshot({ path: __dirname + '/test-trend.png' });
  const pipHash = await page.evaluate(() => {
    const c = document.getElementById('stage');
    const d = c.getContext('2d').getImageData(c.width - 240, c.height - 440, 220, 420).data;
    let s = 0; for (let i = 0; i < d.length; i += 401) s += d[i];
    return s;
  });
  console.log('PiP corner has non-background pixels:', pipHash > 0);

  /* copy-cam: trend upload + fake camera */
  await page.click('.tabbtn[data-tab="copycam"]');
  await sleep(300);
  const [chooser2] = await Promise.all([
    page.waitForFileChooser({ timeout: 15000 }),
    page.click('#btnCcTrend'),
  ]);
  await chooser2.accept(['/home/hatch/workspace/trend-lab/test-dance.mp4']);
  await page.click('#btnCcCam');
  await sleep(6000);
  const cc = await page.evaluate(() => {
    const c = document.getElementById('ccCanvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let nz = 0; for (let i = 0; i < d.length; i += 997) if (d[i] > 12) nz++;
    return { label: document.getElementById('ccScoreLabel').textContent, score: document.getElementById('ccScore').textContent, nz };
  });
  console.log('copy-cam:', JSON.stringify(cc));
  await page.screenshot({ path: __dirname + '/test-copycam.png' });
  console.log('pageerrors:', errors.length ? errors.join(' | ') : 'none');
  const ok = /Pose engine ready/.test(status) && vidState.ready >= 1 && !vidState.paused && cc.nz > 50;
  console.log(ok ? 'TREND+COPYCAM UI PATH PASSED' : 'TREND+COPYCAM UI PATH INCOMPLETE');
  await browser.close();
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
