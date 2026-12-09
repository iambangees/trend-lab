/* TrendLab — headless browser checks: page health, editor, puppet, recorder,
   and a real attempt at the MediaPipe face/pose pipeline. */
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
  await sleep(1500);
  log('page loads, helpers present', await page.evaluate(() => !!(window.TrendHelpers && window.__trendlab)));
  log('no page errors on load', errors.length === 0, errors.join(' | '));

  /* ---------- puppet: built-in dance animates ---------- */
  const hash = () => page.evaluate(() => {
    const c = document.getElementById('stage');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let s = 0; for (let i = 0; i < d.length; i += 997) s = (s * 31 + d[i]) >>> 0;
    return s;
  });
  const h1 = await hash(); await sleep(650); const h2 = await hash();
  log('puppet canvas changes between frames (dance animating)', h1 !== h2, h1 + ' vs ' + h2);
  await page.screenshot({ path: __dirname + '/test-puppet.png' });

  /* ---------- puppet: recording produces a file ---------- */
  await page.click('#btnPupRecord');
  await sleep(2600);
  await page.click('#btnPupRecord');
  await sleep(1200);
  const rec = await page.evaluate(async () => {
    const v = document.getElementById('pupPreview');
    const a = document.getElementById('pupDownload');
    let size = -1;
    if (v.src) { try { size = (await (await fetch(v.src)).blob()).size; } catch (e) {} }
    return { wrap: document.getElementById('pupPreviewWrap').style.display, size, name: a.getAttribute('download'),
             status: document.getElementById('pupRecStatus').textContent };
  });
  log('puppet recording produces a non-empty file', rec.wrap !== 'none' && rec.size > 1000, JSON.stringify(rec));

  /* ---------- editor: sample + filter + download ---------- */
  await page.click('.tabbtn[data-tab="editor"]');
  await sleep(300);
  await page.click('#btnEdSample');
  await page.waitForFunction(() => document.getElementById('edControls').style.display !== 'none', { timeout: 20000 });
  const px = () => page.evaluate(() => {
    const c = document.getElementById('edCanvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 401) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
    return { r: r / n, g: g / n, b: b / n, w: c.width, h: c.height };
  });
  const before = await px();
  await page.click('.filterchip[data-filter="pop"]');
  await sleep(400);
  const after = await px();
  const delta = Math.abs(before.r - after.r) + Math.abs(before.g - after.g) + Math.abs(before.b - after.b);
  log('editor loads sample and renders', before.w > 100 && before.h > 100, JSON.stringify(before));
  log('editor filter visibly changes pixels', delta > 3, 'delta=' + delta.toFixed(2));
  await page.click('#btnEdDownload');
  await sleep(1500);
  const dlStatus = await page.evaluate(() => document.getElementById('edStatus').textContent);
  log('editor download fires (full-res render + save)', /Saved at \d+×\d+/.test(dlStatus), dlStatus);
  await page.screenshot({ path: __dirname + '/test-editor.png' });

  /* ---------- MediaPipe face detection on the sample person ---------- */
  const face = await page.evaluate(async () => {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = 'sample-face.jpg'; });
    try {
      const fd = await window.__trendlab.getFaceDetector();
      const out = fd.detect(img);
      const d = out && out.detections && out.detections[0];
      return { ok: !!d, box: d ? d.boundingBox : null, n: out ? out.detections.length : 0 };
    } catch (e) { return { ok: false, error: String(e).slice(0, 240) }; }
  });
  log('MediaPipe FaceDetector runs on sample person', face.ok, JSON.stringify(face).slice(0, 260));

  /* ---------- sample-face button end-to-end (auto-crop path) ---------- */
  await page.click('.tabbtn[data-tab="puppet"]');
  await sleep(200);
  await page.click('#btnPupSample');
  let faceStatus = '';
  for (let i = 0; i < 20; i++) { await sleep(1500); faceStatus = await page.evaluate(() => document.getElementById('faceStatus').textContent); if (/Face found|No face|couldn't load/.test(faceStatus)) break; }
  log('sample face flow resolves with a clear status', /Face found|No face|couldn't load/.test(faceStatus), faceStatus);
  await page.screenshot({ path: __dirname + '/test-face.png' });

  /* ---------- MediaPipe pose on a still image ---------- */
  const poseImg = await page.evaluate(async () => {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = 'sample-face.jpg'; });
    try {
      const lm = await window.__trendlab.getPoseLandmarker('IMAGE');
      const out = lm.detect(img);
      const l = out && out.landmarks && out.landmarks[0];
      return { ok: !!l, n: l ? l.length : 0, nose: l ? l[0] : null, lWrist: l ? l[15] : null, rAnkle: l ? l[28] : null };
    } catch (e) { return { ok: false, error: String(e).slice(0, 240) }; }
  });
  log('MediaPipe PoseLandmarker (IMAGE) finds landmarks', poseImg.ok && poseImg.n === 33, JSON.stringify(poseImg).slice(0, 300));

  /* ---------- MediaPipe pose on a playing video (the trend path) ---------- */
  const poseVid = await page.evaluate(async () => {
    try {
      const lm = await window.__trendlab.getPoseLandmarker('VIDEO');
      const v = document.createElement('video');
      v.muted = true; v.loop = true; v.playsInline = true;
      v.src = 'http://127.0.0.1:8907/test-dance.mp4';
      await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = rej; });
      await v.play();
      let found = null;
      const t0 = performance.now();
      while (performance.now() - t0 < 9000) {
        const out = lm.detectForVideo(v, performance.now());
        if (out && out.landmarks && out.landmarks[0]) { found = out.landmarks[0]; break; }
        await new Promise(r => setTimeout(r, 120));
      }
      v.pause();
      return { ok: !!found, n: found ? found.length : 0, nose: found ? found[0] : null };
    } catch (e) { return { ok: false, error: String(e).slice(0, 240) }; }
  });
  log('MediaPipe PoseLandmarker (VIDEO) tracks the trend video', poseVid.ok && poseVid.n === 33, JSON.stringify(poseVid).slice(0, 300));

  log('no page errors overall', errors.length === 0, errors.slice(0, 4).join(' | '));
  await browser.close();
  const failed = results.filter(r => !r[1]).length;
  console.log('\n' + (results.length - failed) + '/' + results.length + ' browser checks passed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
