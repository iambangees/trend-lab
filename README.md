# TrendLab

**Your face. Every trend.**

A browser studio with three tools, all running entirely on the device — no server, no uploads, no API keys:

1. **Trend Puppet** — upload a photo and your face (auto-detected with MediaPipe FaceDetector, with manual X/Y/size sliders as fallback) becomes the head of a cartoon puppet on a 720×1280 (9:16) stage. The puppet dances to built-in procedural choreography (Bounce, Wave, Shuffle) or copies the moves of a trend video you upload, tracked live with MediaPipe PoseLandmarker. Body colours and backgrounds are switchable, the source video can ride in the corner, and the stage records to MP4 where the browser supports it (WebM otherwise).
2. **Copy-Cam** — a trend video on the left, your camera on the right, one composite canvas you can record. When the pose engine loads, both sides are pose-tracked and a live move-match score (hip-centre/scale-normalised joint distance) rates how closely you match.
3. **Photo Editor** — preset filters (Original, Vintage, B&W, Warm, Cool, Pop, Fade, Dramatic), adjustment sliders (brightness, contrast, saturation, hue, sepia, greyscale, blur), rotate/flip, a draggable crop box with Free / 1:1 / 4:5 / 9:16 presets, a draggable text overlay, and full-resolution PNG download.

## Honest limits

The puppet is a cartoon — a face on a drawn body that follows the moves. It is not the realistic AI video that swaps a real dancer's body for yours; that needs cloud GPU models. Pose and face models are Google's MediaPipe models, downloaded once from a CDN and run on-device; if they can't load, the built-in dances, the side-by-side recorder and the editor still work and the affected feature says so plainly.

## Tech

- Static site in `site/` (no build step): `index.html`, `app.js`, `helpers.js` (pure pose/choreography/filter/crop math, also exported for Node tests), `sw.js` (network-first, cache `trendlab-v1`), `manifest.webmanifest`, PIL-generated icons/banner, `sample.jpg` (editor sample) and `sample-face.jpg` (AI-generated sample dancer).
- MediaPipe tasks-vision 0.10.14 via jsDelivr ES module + WASM fileset; models: `pose_landmarker_lite` and `blaze_face_short_range` from `storage.googleapis.com/mediapipe-models`. Loaded lazily, GPU delegate with CPU fallback, all failures caught and surfaced.
- Poses live in one shared space ({joint: {x, y, v}}, mirrored) whether they come from landmarks or from the procedural dances, so smoothing, rendering and scoring are shared code.

## Tests

- `node test-unit.js` — 46 assertions over the pure helpers (pose mirroring/smoothing, score invariance to translation and scale, choreography sanity, face-crop clamping, filter strings, crop math, mime choice).
- `node test-browser.js` — headless Chromium (puppeteer + local CONNECT proxy from `~/workspace/demo-video`): page health, puppet animation, MP4 recording (~390 KB for 2.6 s), editor sample/filter/download, and real MediaPipe runs — FaceDetector found the sample face; PoseLandmarker returned all 33 landmarks in both IMAGE and VIDEO modes. 12/12 passed.
- `node test-trend.js` — the real UI path: trend video uploaded through the file input engages the pose engine ("Pose engine ready"), the PiP renders, and Copy-Cam composites trend + (fake) camera with the score engine on. Passed. The live score number itself needs a real person in front of the camera, so it shows "–" in headless testing.

Run locally: `python3 -m http.server` inside `trend-lab/` and open `/site/`.
