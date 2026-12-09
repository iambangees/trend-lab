/* TrendLab v2 — headless checks for the character body upgrade and the
   cut-out dancer mode (real MediaPipe segmentation on the sample dancer,
   framed fallback on a person-less photo, recording in cut-out mode). */
const puppeteer = require('/home/hatch/workspace/demo-video/node_modules/puppeteer');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
function log(name, ok, extra) { results.push([name, ok]); console.log((ok ? 'PASS' : 'FAIL') + ' — ' + name + (extra ? ' :: ' + extra : '')); }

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
  page.on('pageerror', e => errors.push('pageerror: ' + String(e).slice(0, 200)));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 200)); });

  await page.goto('http://127.0.0.1:8907/site/', { waitUntil: 'networkidle2', timeout: 60000 });
  await sleep(1800);
  log('page loads with v2 hooks', await page.evaluate(() => !!(window.__trendlab && window.__trendlab.puppet && window.__trendlab.getImageSegmenter)));
  log('starts in character mode', await page.evaluate(() => window.__trendlab.puppet.mode() === 'character'));

  /* ---------- character: bigger head + filled shirt torso ---------- */
  const metrics = await page.evaluate(() => window.__trendlab.puppet.metrics());
  log('head is ~35% bigger than v1 (headR/shW >= 0.78; v1 was 0.62)',
    metrics.shW > 0 && metrics.headR / metrics.shW >= 0.78, JSON.stringify(metrics));
  const torso = await page.evaluate(() => {
    const c = document.getElementById('stage');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let hits = 0, n = 0;
    for (let y = 420; y < 630; y += 3) {
      for (let x = 305; x < 415; x += 3) {
        const i = (y * c.width + x) * 4;
        const dr = d[i] - 79, dg = d[i + 1] - 70, db = d[i + 2] - 229; /* body colour #4f46e5 */
        n++; if (dr * dr + dg * dg + db * db < 3600) hits++;
      }
    }
    return { hits, n };
  });
  log('torso region is filled with the shirt colour (not a stick line)', torso.hits > 300, JSON.stringify(torso));
  await page.screenshot({ path: __dirname + '/test-v2-character.png' });

  /* ---------- cut-out: real segmentation of the sample dancer ---------- */
  await page.click('#modeCutout');
  await sleep(200);
  log('mode switch persists to cutout', await page.evaluate(() =>
    window.__trendlab.puppet.mode() === 'cutout' && sessionStorage.getItem('tl-puppet-mode') === 'cutout'));
  await page.click('#btnPupSample');
  let cs = null;
  for (let i = 0; i < 40; i++) {
    await sleep(2000);
    cs = await page.evaluate(() => window.__trendlab.puppet.cutoutState());
    if (cs.has && !cs.busy) break;
  }
  log('cut-out built from the sample dancer', !!(cs && cs.has), JSON.stringify(cs).slice(0, 220));
  log('cut-out is a real segmentation (not the framed fallback)', !!(cs && cs.has && cs.framed === false),
    cs ? String(cs.status).slice(0, 140) : 'no state');
  await sleep(600);
  await page.screenshot({ path: __dirname + '/test-v2-cutout.png' });

  /* ---------- cut-out: the dancer actually moves ---------- */
  const roots = [];
  for (let i = 0; i < 9; i++) {
    roots.push(await page.evaluate(() => window.__trendlab.puppet.cutoutState().root));
    await sleep(200);
  }
  const ys = roots.filter(Boolean).map(r => r.y);
  const yRange = ys.length ? Math.max(...ys) - Math.min(...ys) : 0;
  log('cut-out root motion is live (hip y travels with the dance)', ys.length >= 7 && yRange > 0.004,
    'yRange=' + yRange.toFixed(4) + ' samples=' + ys.length);
  const hash = () => page.evaluate(() => {
    const c = document.getElementById('stage');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let s = 0; for (let i = 0; i < d.length; i += 997) s = (s * 31 + d[i]) >>> 0;
    return s;
  });
  const h1 = await hash(); await sleep(700); const h2 = await hash();
  log('cut-out stage pixels change between frames', h1 !== h2, h1 + ' vs ' + h2);

  /* ---------- cut-out: recording still produces a file ---------- */
  await page.click('#btnPupRecord');
  await sleep(2400);
  await page.click('#btnPupRecord');
  await sleep(1200);
  const rec = await page.evaluate(async () => {
    const v = document.getElementById('pupPreview');
    let size = -1;
    if (v.src) { try { size = (await (await fetch(v.src)).blob()).size; } catch (e) {} }
    return { wrap: document.getElementById('pupPreviewWrap').style.display, size,
             status: document.getElementById('pupRecStatus').textContent };
  });
  log('recording works in cut-out mode', rec.wrap !== 'none' && rec.size > 1000, JSON.stringify(rec));

  /* ---------- framed fallback: a photo with nobody in it ---------- */
  const [chooser] = await Promise.all([
    page.waitForFileChooser({ timeout: 15000 }),
    page.click('#btnPupPick'),
  ]);
  await chooser.accept(['/home/hatch/workspace/trend-lab/site/sample.jpg']);
  let fs2 = null;
  for (let i = 0; i < 40; i++) {
    await sleep(2000);
    fs2 = await page.evaluate(() => window.__trendlab.puppet.cutoutState());
    if (fs2.has && !fs2.busy && fs2.framed) break;
    if (fs2.has && !fs2.busy && /Cut-out ready/.test(fs2.status)) break;
  }
  log('person-less photo falls back to the framed dancer', !!(fs2 && fs2.has && fs2.framed === true),
    fs2 ? String(fs2.status).slice(0, 160) : 'no state');
  await page.screenshot({ path: __dirname + '/test-v2-framed.png' });

  log('no page errors overall', errors.length === 0, errors.slice(0, 4).join(' | '));
  await browser.close();
  const failed = results.filter(r => !r[1]).length;
  console.log('\n' + (results.length - failed) + '/' + results.length + ' v2 browser checks passed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
