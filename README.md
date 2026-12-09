# TrendLab

**Your face. Every trend.**

A browser studio with three tools, all running entirely on the device — no server, no uploads, no API keys:

1. **Trend Puppet** — two ways to star on a 720×1280 (9:16) stage, switchable per session:
   - **Character** — your face (auto-detected with MediaPipe FaceDetector, manual X/Y/size sliders as fallback) on a chunky cartoon body: filled shirt torso in your chosen colour, shirt sleeves with skin-tone forearms and hands, trousers and shoes, and a head ~35% bigger than the v1 stickman.
   - **Cut-out dancer** — MediaPipe ImageSegmenter (selfie segmenter) removes your photo's background and the whole of you dances as one piece: hip position, body-height scale, shoulder-line tilt and a knee-bend bounce are derived from the same pose stream (`rootMotionFromPose`). If segmentation can't run or finds no person, the whole photo dances in a rounded frame instead — no dead ends.
   Either mode dances to built-in procedural choreography (Bounce, Wave, Shuffle) or copies the moves of a trend video you upload, tracked live with MediaPipe PoseLandmarker. Backgrounds are switchable, the source video can ride in the corner, and the stage records to MP4 where the browser supports it (WebM otherwise).
2. **Copy-Cam** — a trend video on the left, your camera on the right, one composite canvas you can record. When the pose engine loads, both sides are pose-tracked and a live move-match score (hip-centre/scale-normalised joint distance) rates how closely you match.
3. **Photo Editor** — preset filters (Original, Vintage, B&W, Warm, Cool, Pop, Fade, Dramatic), adjustment sliders (brightness, contrast, saturation, hue, sepia, greyscale, blur), rotate/flip, a draggable crop box with Free / 1:1 / 4:5 / 9:16 presets, a draggable text overlay, and full-resolution PNG download.

## Honest limits

The character is a cartoon — a face on a drawn body that follows the moves. The cut-out is your whole photo and moves as one piece: it travels, tilts and bounces with the dancer, but its limbs don't bend, because it's still one flat picture. Neither is the realistic AI video that swaps a real dancer's body for yours; that needs cloud GPU models. Pose, face and segmentation models are Google's MediaPipe models, downloaded once from a CDN and run on-device; if they can't load, the built-in dances, the side-by-side recorder and the editor still work and the affected feature says so plainly.

## Tech

- Static site in `site/` (no build step): `index.html`, `app.js`, `helpers.js` (pure pose/choreography/root-motion/filter/crop math, also exported for Node tests), `sw.js` (network-first, cache `trendlab-v2`), `manifest.webmanifest`, PIL-generated icons/banner, `sample.jpg` (editor sample) and `sample-face.jpg` (AI-generated sample dancer).
- MediaPipe tasks-vision 0.10.14 via jsDelivr ES module + WASM fileset; models: `pose_landmarker_lite`, `blaze_face_short_range` (`.tflite`, not `.task`) and `image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite` from `storage.googleapis.com/mediapipe-models`. Loaded lazily, GPU delegate with CPU fallback, all failures caught and surfaced. The segmenter's single confidence mask is the person mask (verified empirically: 1.0 on the person, 0 on the background; its category mask is inverted by comparison, so don't use it).
- Poses live in one shared space ({joint: {x, y, v}}, mirrored) whether they come from landmarks or from the procedural dances, so smoothing, rendering, scoring and the cut-out's root motion are shared code.

## Tests

- `node test-unit.js` — 60 assertions over the pure helpers (pose mirroring/smoothing, score invariance to translation and scale, choreography sanity, cut-out root motion — standing pose neutral, shifted/crouched/tilted poses move the right values — face-crop clamping, filter strings, crop math, mime choice).
- `node test-browser.js` — headless Chromium (puppeteer + local CONNECT proxy from `~/workspace/demo-video`): page health, puppet animation, MP4 recording (~390 KB for 2.6 s), editor sample/filter/download, and real MediaPipe runs — FaceDetector found the sample face; PoseLandmarker returned all 33 landmarks in both IMAGE and VIDEO modes. 12/12 passed.
- `node test-browser-v2.js` — the v2 checks: character head radius 0.84× shoulder width (v1: 0.62×) with the torso region fully filled in the shirt colour; cut-out mode segmenting the sample dancer for real (not the framed fallback), root motion travelling with a built-in dance, recording in cut-out mode (~374 KB MP4), and a person-less photo falling back to the framed dancer. 12/12 passed. A combined check also confirmed the cut-out's root x/y travel when driven by a trend video's pose.
- `node test-trend.js` — the real UI path: trend video uploaded through the file input engages the pose engine ("Pose engine ready"), the PiP renders, and Copy-Cam composites trend + (fake) camera with the score engine on. Passed. The live score number itself needs a real person in front of the camera, so it shows "–" in headless testing.

Run locally: `python3 -m http.server` inside `trend-lab/` and open `/site/`.
