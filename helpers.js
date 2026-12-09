/* TrendLab — pure helpers: pose math, choreography, editor filter/crop math.
   No DOM, no network. Exported for Node unit tests and used by app.js. */
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.TrendHelpers = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /* ---------------- pose space ----------------
     A pose is { jointName: {x, y, v} } in frame space: x,y in 0..1, y down,
     v = visibility 0..1. The same space is used for MediaPipe landmarks
     (after mirroring) and for the built-in choreography. */

  var JOINTS = ["nose", "leftShoulder", "rightShoulder", "leftElbow", "rightElbow",
    "leftWrist", "rightWrist", "leftHip", "rightHip", "leftKnee", "rightKnee",
    "leftAnkle", "rightAnkle"];

  var MAIN_JOINTS = ["leftShoulder", "rightShoulder", "leftElbow", "rightElbow",
    "leftWrist", "rightWrist", "leftHip", "rightHip", "leftKnee", "rightKnee",
    "leftAnkle", "rightAnkle"];

  /* MediaPipe PoseLandmarker landmark indices for our joints */
  var LM_INDEX = {
    nose: 0, leftShoulder: 11, rightShoulder: 12, leftElbow: 13, rightElbow: 14,
    leftWrist: 15, rightWrist: 16, leftHip: 23, rightHip: 24, leftKnee: 25,
    rightKnee: 26, leftAnkle: 27, rightAnkle: 28
  };

  /* landmarks: array of {x, y, visibility} in image space.
     Mirror X so the puppet behaves like a mirror (raise your right hand,
     the puppet's stage-right hand rises). */
  function landmarksToPose(landmarks) {
    if (!landmarks || !landmarks.length) return null;
    var pose = {}, name, lm;
    for (var i = 0; i < JOINTS.length; i++) {
      name = JOINTS[i];
      lm = landmarks[LM_INDEX[name]];
      if (!lm) continue;
      pose[name] = { x: 1 - lm.x, y: lm.y, v: (lm.visibility == null ? 1 : lm.visibility) };
    }
    return Object.keys(pose).length >= 6 ? pose : null;
  }

  function clonePose(p) {
    if (!p) return null;
    var out = {}, k;
    for (k in p) out[k] = { x: p[k].x, y: p[k].y, v: p[k].v };
    return out;
  }

  /* Exponential smoothing: move `prev` toward `target` by alpha (0..1). */
  function lerpPose(prev, target, alpha) {
    if (!target) return clonePose(prev);
    if (!prev) return clonePose(target);
    var out = {}, k, a, b;
    for (k in target) {
      a = prev[k]; b = target[k];
      if (a) out[k] = { x: a.x + (b.x - a.x) * alpha, y: a.y + (b.y - a.y) * alpha, v: b.v };
      else out[k] = { x: b.x, y: b.y, v: b.v };
    }
    return out;
  }

  function mid(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
  function dist(a, b) { var dx = a.x - b.x, dy = a.y - b.y; return Math.sqrt(dx * dx + dy * dy); }

  /* Translate so the hip centre is the origin; scale so shoulder width = 1.
     Returns { joint: {x, y} } for the main joints, or null if the pose
     lacks the joints needed to normalise. */
  function normalizePose(pose) {
    if (!pose || !pose.leftHip || !pose.rightHip || !pose.leftShoulder || !pose.rightShoulder) return null;
    var hipC = mid(pose.leftHip, pose.rightHip);
    var scale = dist(pose.leftShoulder, pose.rightShoulder);
    if (!(scale > 0.0001)) return null;
    var out = {}, i, j, p;
    for (i = 0; i < MAIN_JOINTS.length; i++) {
      j = MAIN_JOINTS[i]; p = pose[j];
      if (p) out[j] = { x: (p.x - hipC.x) / scale, y: (p.y - hipC.y) / scale };
    }
    return out;
  }

  /* Move-match score 0..100 between two poses, invariant to where each
     person stands in frame and how big they are. null if not comparable. */
  function poseScore(a, b) {
    var na = normalizePose(a), nb = normalizePose(b);
    if (!na || !nb) return null;
    var sum = 0, n = 0, i, j;
    for (i = 0; i < MAIN_JOINTS.length; i++) {
      j = MAIN_JOINTS[i];
      if (na[j] && nb[j]) { sum += dist(na[j], nb[j]); n++; }
    }
    if (n < 6) return null;
    var d = sum / n;
    var s = Math.round(100 * (1 - d / 1.1));
    return Math.max(0, Math.min(100, s));
  }

  /* ---------------- choreography ----------------
     Procedural dances in the same pose space. t is seconds. */

  function basePose() {
    return {
      nose:         { x: 0.500, y: 0.160, v: 1 },
      leftShoulder: { x: 0.415, y: 0.280, v: 1 },
      rightShoulder:{ x: 0.585, y: 0.280, v: 1 },
      leftElbow:    { x: 0.345, y: 0.400, v: 1 },
      rightElbow:   { x: 0.655, y: 0.400, v: 1 },
      leftWrist:    { x: 0.325, y: 0.520, v: 1 },
      rightWrist:   { x: 0.675, y: 0.520, v: 1 },
      leftHip:      { x: 0.445, y: 0.520, v: 1 },
      rightHip:     { x: 0.555, y: 0.520, v: 1 },
      leftKnee:     { x: 0.435, y: 0.720, v: 1 },
      rightKnee:    { x: 0.565, y: 0.720, v: 1 },
      leftAnkle:    { x: 0.430, y: 0.920, v: 1 },
      rightAnkle:   { x: 0.570, y: 0.920, v: 1 }
    };
  }

  function shiftY(p, joints, dy) {
    for (var i = 0; i < joints.length; i++) p[joints[i]].y += dy;
  }
  function shiftX(p, joints, dx) {
    for (var i = 0; i < joints.length; i++) p[joints[i]].x += dx;
  }
  var UPPER = ["nose", "leftShoulder", "rightShoulder", "leftElbow", "rightElbow", "leftWrist", "rightWrist", "leftHip", "rightHip"];

  var DANCES = {
    bounce: {
      name: "Bounce", bpm: 112,
      pose: function (t) {
        var p = basePose(), ph = 2 * Math.PI * (112 / 60) * t;
        var bob = 0.028 * Math.sin(2 * ph);
        shiftY(p, UPPER, bob);
        var bend = 0.5 + 0.5 * Math.sin(2 * ph + Math.PI);
        p.leftKnee.y -= 0.030 * bend; p.rightKnee.y -= 0.030 * bend;
        p.leftKnee.x -= 0.012 * bend; p.rightKnee.x += 0.012 * bend;
        var sw = Math.sin(ph);
        p.leftWrist.x -= 0.050 * sw; p.rightWrist.x -= 0.050 * sw;
        p.leftWrist.y -= 0.020 * Math.abs(sw); p.rightWrist.y -= 0.020 * Math.abs(sw);
        p.leftElbow.x -= 0.025 * sw; p.rightElbow.x -= 0.025 * sw;
        return p;
      }
    },
    wave: {
      name: "Wave", bpm: 96,
      pose: function (t) {
        var p = basePose(), ph = 2 * Math.PI * (96 / 60) * t;
        var sway = 0.020 * Math.sin(ph);
        shiftX(p, UPPER, sway);
        p.leftHip.x -= sway * 0.5; p.rightHip.x -= sway * 0.5;
        shiftY(p, UPPER, 0.010 * Math.sin(2 * ph));
        p.rightElbow.x = 0.690; p.rightElbow.y = 0.300;
        p.rightWrist.x = 0.710 + 0.055 * Math.sin(3 * ph);
        p.rightWrist.y = 0.150 + 0.012 * Math.sin(6 * ph);
        p.nose.x += 0.012 * Math.sin(3 * ph);
        return p;
      }
    },
    shuffle: {
      name: "Shuffle", bpm: 126,
      pose: function (t) {
        var p = basePose(), ph = 2 * Math.PI * (126 / 60) * t;
        var sL = Math.max(0, Math.sin(ph)), sR = Math.max(0, Math.sin(ph + Math.PI));
        p.leftAnkle.y -= 0.090 * sL; p.leftAnkle.x += 0.030 * sL;
        p.leftKnee.y -= 0.120 * sL; p.leftKnee.x += 0.020 * sL;
        p.rightAnkle.y -= 0.090 * sR; p.rightAnkle.x -= 0.030 * sR;
        p.rightKnee.y -= 0.120 * sR; p.rightKnee.x -= 0.020 * sR;
        shiftY(p, UPPER, 0.015 * Math.sin(2 * ph));
        p.leftWrist.y -= 0.050 * sR; p.rightWrist.y -= 0.050 * sL;
        p.leftElbow.y -= 0.025 * sR; p.rightElbow.y -= 0.025 * sL;
        return p;
      }
    }
  };

  function dancePose(id, t) {
    var d = DANCES[id] || DANCES.bounce;
    return d.pose(t || 0);
  }

  /* ---------------- cut-out root motion ----------------
     The cut-out dancer is one flat picture, so instead of joints it is
     driven by whole-body motion derived from a pose: where the hips are
     (stage position), how tall the body stands (scale), how the shoulder
     line tilts, and how bent the knees are (bounce). A neutral standing
     pose (basePose) yields { x: 0.5, y: 0.52, scale: 1, tilt: 0,
     bounce: ~0 }. Returns null when the pose lacks hips or shoulders. */

  var REF_BODY_H = 0.76; /* nose→ankle span of basePose() */

  /* Knee bend for one leg: perpendicular distance of the knee from the
     straight hip→ankle line, normalised by the leg's path length.
     0 = perfectly straight leg. */
  function kneeBend(hip, knee, ankle) {
    if (!hip || !knee || !ankle) return 0;
    var path = dist(hip, knee) + dist(knee, ankle);
    if (!(path > 0.0001)) return 0;
    var dx = ankle.x - hip.x, dy = ankle.y - hip.y;
    var len = Math.sqrt(dx * dx + dy * dy);
    if (!(len > 0.0001)) return 0;
    var cross = Math.abs(dx * (knee.y - hip.y) - dy * (knee.x - hip.x));
    return (cross / len) / path;
  }

  function rootMotionFromPose(pose) {
    if (!pose || !pose.leftHip || !pose.rightHip || !pose.leftShoulder || !pose.rightShoulder) return null;
    var hipC = mid(pose.leftHip, pose.rightHip);
    var shC = mid(pose.leftShoulder, pose.rightShoulder);
    var tilt = Math.atan2(pose.rightShoulder.y - pose.leftShoulder.y,
                          pose.rightShoulder.x - pose.leftShoulder.x);
    var headY = pose.nose ? pose.nose.y : shC.y - 0.12;
    var ankY = null;
    if (pose.leftAnkle && pose.rightAnkle) ankY = (pose.leftAnkle.y + pose.rightAnkle.y) / 2;
    else if (pose.leftAnkle) ankY = pose.leftAnkle.y;
    else if (pose.rightAnkle) ankY = pose.rightAnkle.y;
    var scale = 1;
    if (ankY != null) {
      var bodyH = ankY - headY;
      if (bodyH > 0.05) scale = Math.max(0.5, Math.min(1.6, bodyH / REF_BODY_H));
    }
    var bend = (kneeBend(pose.leftHip, pose.leftKnee, pose.leftAnkle) +
                kneeBend(pose.rightHip, pose.rightKnee, pose.rightAnkle)) / 2;
    var bounce = Math.max(0, Math.min(1, bend * 2.2));
    return { x: hipC.x, y: hipC.y, scale: scale, tilt: tilt, bounce: bounce };
  }

  function lerpRootMotion(a, b, alpha) {
    if (!b) return a ? { x: a.x, y: a.y, scale: a.scale, tilt: a.tilt, bounce: a.bounce } : null;
    if (!a) return { x: b.x, y: b.y, scale: b.scale, tilt: b.tilt, bounce: b.bounce };
    return {
      x: a.x + (b.x - a.x) * alpha,
      y: a.y + (b.y - a.y) * alpha,
      scale: a.scale + (b.scale - a.scale) * alpha,
      tilt: a.tilt + (b.tilt - a.tilt) * alpha,
      bounce: a.bounce + (b.bounce - a.bounce) * alpha
    };
  }

  /* ---------------- face crop ----------------
     box: MediaPipe FaceDetector bounding box in pixels {x, y, w, h}.
     Returns a square crop rect in pixels, expanded around the face and
     clamped inside the image. */
  function faceCropFromBox(box, imgW, imgH, pad) {
    pad = (pad == null ? 0.55 : pad);
    var size = Math.max(box.w, box.h) * (1 + 2 * pad);
    size = Math.min(size, imgW, imgH);
    size = Math.max(size, 24);
    var cx = box.x + box.w / 2;
    var cy = box.y + box.h * 0.45;
    var x = Math.round(Math.max(0, Math.min(imgW - size, cx - size / 2)));
    var y = Math.round(Math.max(0, Math.min(imgH - size, cy - size / 2)));
    return { x: x, y: y, w: Math.round(size), h: Math.round(size) };
  }

  /* Square-ish crop from fractional sliders (manual face framing):
     cx, cy, size are fractions of the image's smaller dimension logic —
     size is a fraction of min(imgW, imgH). */
  function manualFaceCrop(cx, cy, sizeFrac, imgW, imgH) {
    var size = Math.max(24, Math.min(imgW, imgH) * Math.max(0.1, Math.min(1, sizeFrac)));
    var x = Math.round(Math.max(0, Math.min(imgW - size, cx * imgW - size / 2)));
    var y = Math.round(Math.max(0, Math.min(imgH - size, cy * imgH - size / 2)));
    return { x: x, y: y, w: Math.round(size), h: Math.round(size) };
  }

  /* ---------------- photo editor ----------------
     Filter state: {brightness, contrast, saturate} in %, hue in deg,
     {sepia, grayscale} in %, blur in px. 100/100/100/0/0/0/0 is neutral. */

  var NEUTRAL_FILTER = { brightness: 100, contrast: 100, saturate: 100, hue: 0, sepia: 0, grayscale: 0, blur: 0 };

  var FILTER_PRESETS = {
    original: { brightness: 100, contrast: 100, saturate: 100, hue: 0, sepia: 0, grayscale: 0, blur: 0 },
    vintage:  { brightness: 105, contrast: 90,  saturate: 80,  hue: 0, sepia: 40, grayscale: 0, blur: 0 },
    bw:       { brightness: 102, contrast: 112, saturate: 100, hue: 0, sepia: 0, grayscale: 100, blur: 0 },
    warm:     { brightness: 105, contrast: 100, saturate: 120, hue: -10, sepia: 25, grayscale: 0, blur: 0 },
    cool:     { brightness: 102, contrast: 100, saturate: 92,  hue: 14, sepia: 0, grayscale: 0, blur: 0 },
    pop:      { brightness: 103, contrast: 115, saturate: 150, hue: 0, sepia: 0, grayscale: 0, blur: 0 },
    fade:     { brightness: 112, contrast: 82,  saturate: 75,  hue: 0, sepia: 12, grayscale: 0, blur: 0 },
    dramatic: { brightness: 95,  contrast: 135, saturate: 110, hue: 0, sepia: 0, grayscale: 0, blur: 0 }
  };

  function buildFilter(s) {
    s = Object.assign({}, NEUTRAL_FILTER, s || {});
    return "brightness(" + s.brightness + "%) contrast(" + s.contrast + "%) saturate(" + s.saturate +
      "%) hue-rotate(" + s.hue + "deg) sepia(" + s.sepia + "%) grayscale(" + s.grayscale +
      "%) blur(" + s.blur + "px)";
  }

  /* frac {x,y,w,h} in 0..1 → pixel rect inside a w×h image, clamped, min 24px */
  function fracToSource(frac, w, h) {
    var fx = Math.max(0, Math.min(0.97, frac.x || 0));
    var fy = Math.max(0, Math.min(0.97, frac.y || 0));
    var fw = Math.max(0.03, Math.min(1 - fx, frac.w || 1));
    var fh = Math.max(0.03, Math.min(1 - fy, frac.h || 1));
    var sx = Math.round(fx * w), sy = Math.round(fy * h);
    var sw = Math.max(24, Math.round(fw * w)), sh = Math.max(24, Math.round(fh * h));
    if (sx + sw > w) sw = w - sx;
    if (sy + sh > h) sh = h - sy;
    return { sx: sx, sy: sy, sw: sw, sh: sh };
  }

  /* Clamp a fractional crop inside the image and (when aspect = w/h in
     pixels is given) force that aspect by adjusting the height, then the
     width if the height overflows. */
  function clampCrop(frac, imgW, imgH, aspect) {
    var w = Math.max(0.08, Math.min(1, frac.w || 1));
    var h = Math.max(0.08, Math.min(1, frac.h || 1));
    if (aspect) {
      h = w * imgW / (aspect * imgH);
      if (h > 1) { h = 1; w = h * aspect * imgH / imgW; }
      if (w > 1) { w = 1; h = w * imgW / (aspect * imgH); }
    }
    var x = Math.max(0, Math.min(1 - w, frac.x || 0));
    var y = Math.max(0, Math.min(1 - h, frac.y || 0));
    return { x: x, y: y, w: w, h: h };
  }

  /* ---------------- recording ---------------- */

  var MIME_CANDIDATES = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"];

  /* supported: array (or Set) of mime strings the browser accepts.
     Returns the most preferred supported candidate, or "" for default. */
  function chooseMime(supported) {
    var set = {};
    (supported || []).forEach(function (m) { set[m] = 1; });
    for (var i = 0; i < MIME_CANDIDATES.length; i++) {
      if (set[MIME_CANDIDATES[i]]) return MIME_CANDIDATES[i];
    }
    return "";
  }

  function extForMime(mime) {
    return mime && mime.indexOf("mp4") !== -1 ? "mp4" : "webm";
  }

  return {
    JOINTS: JOINTS, MAIN_JOINTS: MAIN_JOINTS, LM_INDEX: LM_INDEX,
    landmarksToPose: landmarksToPose, clonePose: clonePose, lerpPose: lerpPose,
    normalizePose: normalizePose, poseScore: poseScore,
    kneeBend: kneeBend, rootMotionFromPose: rootMotionFromPose, lerpRootMotion: lerpRootMotion,
    DANCES: DANCES, dancePose: dancePose, basePose: basePose,
    faceCropFromBox: faceCropFromBox, manualFaceCrop: manualFaceCrop,
    NEUTRAL_FILTER: NEUTRAL_FILTER, FILTER_PRESETS: FILTER_PRESETS,
    buildFilter: buildFilter, fracToSource: fracToSource, clampCrop: clampCrop,
    MIME_CANDIDATES: MIME_CANDIDATES, chooseMime: chooseMime, extForMime: extForMime
  };
});
