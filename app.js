/* TrendLab — trend puppet + copy-cam + photo editor, entirely in the browser.
   Pose/face models: Google MediaPipe tasks-vision, loaded lazily from a CDN.
   Photos, videos and the camera never leave the device. */
"use strict";
var H = window.TrendHelpers;
var $ = function (id) { return document.getElementById(id); };

/* ---------- tabs ---------- */
document.querySelectorAll(".tabbtn").forEach(function (b) {
  b.addEventListener("click", function () {
    document.querySelectorAll(".tabbtn").forEach(function (x) { x.classList.toggle("on", x === b); });
    ["puppet", "copycam", "editor"].forEach(function (t) {
      $("tab-" + t).style.display = (t === b.dataset.tab) ? "" : "none";
    });
    if (b.dataset.tab === "editor") requestAnimationFrame(edPaintCrop);
  });
});

/* ---------- MediaPipe (lazy, failure-tolerant) ---------- */
var MP_VER = "0.10.14";
var MP_BASE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@" + MP_VER;
var POSE_MODEL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task";
var FACE_MODEL = "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite";
var SEG_MODEL = "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite";
var mpVision = null, mpFileset = null, mpLoading = null;
var poseVideo = null, poseImage = null, faceDet = null, imageSeg = null;
var poseFailed = false, faceFailed = false, segFailed = false;

function loadVision() {
  if (mpVision) return Promise.resolve(mpVision);
  if (mpLoading) return mpLoading;
  mpLoading = import(MP_BASE + "/vision_bundle.mjs").then(function (vision) {
    return vision.FilesetResolver.forVisionTasks(MP_BASE + "/wasm").then(function (fs) {
      mpVision = vision; mpFileset = fs; return vision;
    });
  });
  mpLoading.catch(function () { mpLoading = null; });
  return mpLoading;
}

function makeLandmarker(vision, mode) {
  var opts = {
    baseOptions: { modelAssetPath: POSE_MODEL, delegate: "GPU" },
    runningMode: mode, numPoses: 1,
    minPoseDetectionConfidence: 0.4, minPosePresenceConfidence: 0.4, minTrackingConfidence: 0.4
  };
  return vision.PoseLandmarker.createFromOptions(mpFileset, opts).catch(function () {
    opts.baseOptions.delegate = "CPU";
    return vision.PoseLandmarker.createFromOptions(mpFileset, opts);
  });
}

function getPoseLandmarker(mode) {
  if (mode === "VIDEO" && poseVideo) return Promise.resolve(poseVideo);
  if (mode === "IMAGE" && poseImage) return Promise.resolve(poseImage);
  if (poseFailed) return Promise.reject(new Error("pose engine unavailable"));
  return loadVision().then(function (vision) {
    return makeLandmarker(vision, mode);
  }).then(function (lm) {
    if (mode === "VIDEO") poseVideo = lm; else poseImage = lm;
    return lm;
  }).catch(function (e) { poseFailed = true; throw e; });
}

function getFaceDetector() {
  if (faceDet) return Promise.resolve(faceDet);
  if (faceFailed) return Promise.reject(new Error("face detector unavailable"));
  return loadVision().then(function (vision) {
    var opts = {
      baseOptions: { modelAssetPath: FACE_MODEL, delegate: "GPU" },
      runningMode: "IMAGE", minDetectionConfidence: 0.5
    };
    return vision.FaceDetector.createFromOptions(mpFileset, opts).catch(function () {
      opts.baseOptions.delegate = "CPU";
      return vision.FaceDetector.createFromOptions(mpFileset, opts);
    });
  }).then(function (fd) { faceDet = fd; return fd; })
    .catch(function (e) { faceFailed = true; throw e; });
}

/* Person segmentation for the cut-out dancer. The selfie segmenter's
   single confidence mask is the person's confidence (verified: 1.0 on
   the person, 0 on the background). */
function getImageSegmenter() {
  if (imageSeg) return Promise.resolve(imageSeg);
  if (segFailed) return Promise.reject(new Error("segmenter unavailable"));
  return loadVision().then(function (vision) {
    var opts = {
      baseOptions: { modelAssetPath: SEG_MODEL, delegate: "GPU" },
      runningMode: "IMAGE", outputConfidenceMasks: true
    };
    return vision.ImageSegmenter.createFromOptions(mpFileset, opts).catch(function () {
      opts.baseOptions.delegate = "CPU";
      return vision.ImageSegmenter.createFromOptions(mpFileset, opts);
    });
  }).then(function (s) { imageSeg = s; return s; })
    .catch(function (e) { segFailed = true; throw e; });
}

/* ---------- recording helper ---------- */
function supportedMimes() {
  if (typeof MediaRecorder === "undefined") return [];
  return H.MIME_CANDIDATES.filter(function (m) { try { return MediaRecorder.isTypeSupported(m); } catch (e) { return false; } });
}
function startCanvasRecording(canvas, statusEl, previewWrap, previewVideo, downloadA, baseName) {
  var mime = H.chooseMime(supportedMimes());
  var rec;
  try {
    rec = new MediaRecorder(canvas.captureStream(30), mime ? { mimeType: mime } : undefined);
  } catch (e) {
    statusEl.textContent = "Recording isn't supported in this browser.";
    return null;
  }
  var chunks = [];
  rec.ondataavailable = function (ev) { if (ev.data && ev.data.size) chunks.push(ev.data); };
  var usedMime = rec.mimeType || mime || "video/webm";
  rec.onstop = function () {
    var blob = new Blob(chunks, { type: usedMime.split(";")[0] });
    var url = URL.createObjectURL(blob);
    var ext = H.extForMime(usedMime);
    previewVideo.src = url;
    downloadA.href = url;
    downloadA.setAttribute("download", baseName + "." + ext);
    previewWrap.style.display = "";
    statusEl.textContent = "Recorded (" + ext.toUpperCase() + ", " + Math.max(1, Math.round(blob.size / 1024)) + " KB). Preview it below, then download.";
  };
  rec.start(250);
  statusEl.textContent = "Recording… tap Stop when you're done.";
  return rec;
}
function wireRecordButton(btn, canvas, statusEl, previewWrap, previewVideo, downloadA, baseName) {
  var rec = null;
  btn.addEventListener("click", function () {
    if (rec && rec.state === "recording") { rec.stop(); rec = null; btn.textContent = "● Record"; btn.classList.add("rec"); return; }
    rec = startCanvasRecording(canvas, statusEl, previewWrap, previewVideo, downloadA, baseName);
    if (rec) { btn.textContent = "■ Stop"; btn.classList.remove("rec"); }
  });
}

/* ================= TREND PUPPET ================= */
var stage = $("stage"), sctx = stage.getContext("2d");
var BODY_COLORS = ["#4f46e5", "#e11d48", "#059669", "#d97706", "#0ea5e9", "#111827"];
var BG_STYLES = [
  { name: "midnight", type: "grad", from: "#1e1b4b", to: "#0d0f22" },
  { name: "sunset", type: "grad", from: "#f59e0b", to: "#e11d48" },
  { name: "lagoon", type: "grad", from: "#0ea5e9", to: "#065f46" },
  { name: "grape", type: "grad", from: "#7c3aed", to: "#db2777" },
  { name: "paper", type: "solid", color: "#f8fafc" },
  { name: "ink", type: "solid", color: "#111827" }
];
var bodyColor = BODY_COLORS[0], bgStyle = BG_STYLES[0];
var faceImg = null;               // canvas: square face crop
var faceSrc = null;               // full uploaded photo (Image)
var faceFor = null;               // photo the face crop was computed from
var puppetMode = "character";     // "character" | "cutout"
try { puppetMode = sessionStorage.getItem("tl-puppet-mode") === "cutout" ? "cutout" : "character"; } catch (e) {}
var cutout = null;                // {canvas, hipX, topY, hipY, footY, framed}
var cutoutFor = null;             // photo the cut-out was built from
var cutoutBusy = false;
var curRoot = null;               // smoothed root motion for the cut-out
var lastPuppetMetrics = { headR: 0, shW: 0 };
var motionSource = "dance";       // "dance" | "video"
var danceId = "bounce";
var danceStart = performance.now();
var curPose = null;
var pupVideoEl = $("pupVideo");
var pupPose = null, pupPoseBusy = false, pupLastTs = -1;

function makeSwatches(el, colors, cb) {
  colors.forEach(function (c, i) {
    var b = document.createElement("button");
    b.type = "button"; b.className = "swatch" + (i === 0 ? " on" : "");
    b.style.background = typeof c === "string" ? c
      : (c.type === "grad" ? "linear-gradient(160deg," + c.from + "," + c.to + ")" : c.color);
    b.title = typeof c === "string" ? c : c.name;
    b.addEventListener("click", function () {
      el.querySelectorAll(".swatch").forEach(function (x) { x.classList.remove("on"); });
      b.classList.add("on"); cb(c);
    });
    el.appendChild(b);
  });
}
makeSwatches($("bodyColors"), BODY_COLORS, function (c) { bodyColor = c; });
makeSwatches($("bgColors"), BG_STYLES, function (s) { bgStyle = s; });

/* --- face handling --- */
function setFaceFromCrop(rect) {
  if (!faceSrc) return;
  var c = document.createElement("canvas");
  c.width = 480; c.height = 480;
  c.getContext("2d").drawImage(faceSrc, rect.x, rect.y, rect.w, rect.h, 0, 0, 480, 480);
  faceImg = c;
}
function applyManualFace() {
  if (!faceSrc) return;
  var rect = H.manualFaceCrop($("faceX").value / 100, $("faceY").value / 100, $("faceSize").value / 100,
    faceSrc.naturalWidth, faceSrc.naturalHeight);
  setFaceFromCrop(rect);
}
["faceX", "faceY", "faceSize"].forEach(function (id) { $(id).addEventListener("input", applyManualFace); });

function runFaceFlow(img) {
  $("faceStatus").textContent = "Looking for your face…";
  getFaceDetector().then(function (fd) {
    var res = fd.detect(img);
    var det = res && res.detections && res.detections[0];
    if (det && det.boundingBox) {
      var bb = det.boundingBox;
      var rect = H.faceCropFromBox({ x: bb.originX, y: bb.originY, w: bb.width, h: bb.height },
        img.naturalWidth, img.naturalHeight, 0.55);
      setFaceFromCrop(rect);
      $("faceStatus").textContent = "Face found and framed automatically. If it looks off, fine-tune with the sliders below.";
    } else {
      applyManualFace();
      $("faceStatus").textContent = "No face spotted in that photo — the centre crop is on. Frame your face with the sliders below.";
    }
    faceFor = img;
    if (puppetMode === "character") $("faceSliders").style.display = "";
  }).catch(function () {
    applyManualFace();
    faceFor = img;
    if (puppetMode === "character") $("faceSliders").style.display = "";
    $("faceStatus").textContent = "The face-finder couldn't load (it downloads once from a CDN). Centre crop is on — frame your face with the sliders below.";
  });
}

/* --- cut-out building --- */
/* Fallback when segmentation can't run or finds nobody: the whole photo
   in a rounded frame becomes the dancer. */
function framedCutout(img, why) {
  var scale = Math.min(1, 1000 / img.naturalWidth);
  var c = document.createElement("canvas");
  c.width = Math.round(img.naturalWidth * scale);
  c.height = Math.round(img.naturalHeight * scale);
  var x = c.getContext("2d");
  var r = Math.min(48, c.width * 0.06);
  x.beginPath();
  if (x.roundRect) x.roundRect(0, 0, c.width, c.height, r); else x.rect(0, 0, c.width, c.height);
  x.clip();
  x.drawImage(img, 0, 0, c.width, c.height);
  x.strokeStyle = "#ffffff"; x.lineWidth = 10;
  x.stroke();
  cutout = { canvas: c, hipX: 0.5, topY: 0, hipY: 0.55, footY: 0.99, framed: true };
  cutoutFor = img;
  curRoot = null;
  $("cutoutStatus").textContent = why || "The background couldn't be removed from that photo, so your whole photo dances in a frame instead.";
}

function buildCutout(img) {
  if (cutoutBusy || cutoutFor === img) return;
  cutoutBusy = true;
  $("cutoutStatus").textContent = "Cutting you out of the photo — the cutting model downloads once, then it's quick…";
  getImageSegmenter().then(function (seg) {
    var res = seg.segment(img);
    var mask = res && res.confidenceMasks && res.confidenceMasks[0];
    if (!mask) throw new Error("segmenter returned no mask");
    var mw = mask.width, mh = mask.height;
    var conf = mask.getAsFloat32Array();
    /* person coverage + bounding box from the confidence mask */
    var minX = mw, minY = mh, maxX = -1, maxY = -1, hits = 0, total = 0;
    for (var yy = 0; yy < mh; yy += 2) {
      for (var xx = 0; xx < mw; xx += 2) {
        total++;
        if (conf[yy * mw + xx] > 0.5) {
          hits++;
          if (xx < minX) minX = xx; if (xx > maxX) maxX = xx;
          if (yy < minY) minY = yy; if (yy > maxY) maxY = yy;
        }
      }
    }
    var frac = total ? hits / total : 0;
    if (maxX < 0 || frac < 0.005 || frac > 0.995) {
      framedCutout(img, "No person could be picked out of that photo, so your whole photo dances in a frame instead. A clearer, full-body photo usually cuts out cleanly.");
      return;
    }
    /* alpha canvas from the confidence mask (soft ramp = soft edges) */
    var maskC = document.createElement("canvas");
    maskC.width = mw; maskC.height = mh;
    var mctx = maskC.getContext("2d");
    var id = mctx.createImageData(mw, mh);
    for (var i = 0, n = mw * mh; i < n; i++) {
      var a = (conf[i] - 0.35) / 0.3;
      id.data[i * 4] = 255; id.data[i * 4 + 1] = 255; id.data[i * 4 + 2] = 255;
      id.data[i * 4 + 3] = Math.round(255 * Math.max(0, Math.min(1, a)));
    }
    mctx.putImageData(id, 0, 0);
    /* the cut-out itself, capped at 1000 px wide */
    var scale = Math.min(1, 1000 / img.naturalWidth);
    var c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    var x2 = c.getContext("2d");
    x2.drawImage(img, 0, 0, c.width, c.height);
    x2.globalCompositeOperation = "destination-in";
    try { x2.filter = "blur(2px)"; } catch (e) {}
    x2.drawImage(maskC, 0, 0, c.width, c.height);
    try { x2.filter = "none"; } catch (e) {}
    x2.globalCompositeOperation = "source-over";
    cutout = {
      canvas: c,
      hipX: ((minX + maxX) / 2) / mw,
      topY: minY / mh,
      hipY: (minY + (maxY - minY) * 0.52) / mh,
      footY: maxY / mh,
      framed: false
    };
    cutoutFor = img;
    curRoot = null;
    $("cutoutStatus").textContent = "Cut-out ready — that's you, the whole photo, dancing as one piece. Pick the moves below.";
  }).catch(function () {
    framedCutout(img);
  }).then(function () { cutoutBusy = false; });
}

function loadFacePhoto(img) {
  faceSrc = img;
  if (puppetMode === "cutout") {
    $("faceStatus").textContent = "Photo loaded — making your cut-out…";
    buildCutout(img);
  } else {
    runFaceFlow(img);
  }
}

/* --- puppet mode switch (Character / Cut-out) --- */
function setPuppetMode(m) {
  puppetMode = m;
  try { sessionStorage.setItem("tl-puppet-mode", m); } catch (e) {}
  $("modeCharacter").className = m === "character" ? "on" : "ghost";
  $("modeCutout").className = m === "cutout" ? "on" : "ghost";
  $("cutoutStatus").style.display = m === "cutout" ? "" : "none";
  $("faceSliders").style.display = (m === "character" && faceFor && faceFor === faceSrc) ? "" : "none";
  if (!faceSrc) return;
  if (m === "cutout" && cutoutFor !== faceSrc) buildCutout(faceSrc);
  if (m === "character" && faceFor !== faceSrc) runFaceFlow(faceSrc);
}
$("modeCharacter").addEventListener("click", function () { setPuppetMode("character"); });
$("modeCutout").addEventListener("click", function () { setPuppetMode("cutout"); });
$("btnPupPick").addEventListener("click", function () { $("pupFile").click(); });
$("pupFile").addEventListener("change", function () {
  var f = this.files && this.files[0]; if (!f) return;
  var img = new Image();
  img.onload = function () { loadFacePhoto(img); };
  img.src = URL.createObjectURL(f);
});
$("btnPupSample").addEventListener("click", function () {
  var img = new Image();
  img.onload = function () { loadFacePhoto(img); };
  img.onerror = function () { $("faceStatus").textContent = "The sample face couldn't be loaded."; };
  img.src = "sample-face.jpg";
});

/* --- motion source switching --- */
function setMotionSource(src) {
  motionSource = src;
  $("srcDance").className = src === "dance" ? "on" : "ghost";
  $("srcVideo").className = src === "video" ? "on" : "ghost";
  $("danceControls").style.display = src === "dance" ? "" : "none";
  $("videoControls").style.display = src === "video" ? "" : "none";
  if (src === "dance") { danceStart = performance.now(); if (!pupVideoEl.paused) pupVideoEl.pause(); }
}
$("srcDance").addEventListener("click", function () { setMotionSource("dance"); });
$("srcVideo").addEventListener("click", function () { setMotionSource("video"); });
document.querySelectorAll(".dancebtn").forEach(function (b) {
  b.addEventListener("click", function () {
    document.querySelectorAll(".dancebtn").forEach(function (x) { x.classList.toggle("on", x === b); x.classList.toggle("ghost", x !== b); });
    danceId = b.dataset.dance; danceStart = performance.now();
  });
});
$("btnPupTrend").addEventListener("click", function () { $("pupTrendFile").click(); });
$("pupTrendFile").addEventListener("change", function () {
  var f = this.files && this.files[0]; if (!f) return;
  pupVideoEl.src = URL.createObjectURL(f);
  pupVideoEl.play().catch(function () {});
  $("poseStatus").textContent = "Loading the pose engine (one-time download)…";
  getPoseLandmarker("VIDEO").then(function () {
    $("poseStatus").textContent = "Pose engine ready — the puppet is copying your video. It tracks best when the dancer's whole body is in frame.";
  }).catch(function () {
    $("poseStatus").textContent = "The pose engine couldn't load in this browser or network, so the puppet can't copy videos right now. The built-in dances still work.";
    setMotionSource("dance");
  });
});

/* --- puppet drawing --- */
var SKIN = "#c68642", TROUSERS = "#2b3040", SHOE = "#14161c";
function drawBackground(ctx, w, h) {
  if (bgStyle.type === "grad") {
    var g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, bgStyle.from); g.addColorStop(1, bgStyle.to);
    ctx.fillStyle = g;
  } else ctx.fillStyle = bgStyle.color;
  ctx.fillRect(0, 0, w, h);
}
/* A tapered limb segment: a filled quad from width w1 at a to w2 at b,
   with round joint circles at both ends — reads as a chunky cartoon
   limb, not a stick. */
function limbSeg(ctx, a, b, w1, w2, color) {
  if (!a || !b) return;
  var dx = b.x - a.x, dy = b.y - a.y;
  var len = Math.hypot(dx, dy) || 1;
  var nx = -dy / len, ny = dx / len;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(a.x + nx * w1 / 2, a.y + ny * w1 / 2);
  ctx.lineTo(b.x + nx * w2 / 2, b.y + ny * w2 / 2);
  ctx.lineTo(b.x - nx * w2 / 2, b.y - ny * w2 / 2);
  ctx.lineTo(a.x - nx * w1 / 2, a.y - ny * w1 / 2);
  ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.arc(a.x, a.y, w1 / 2, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(b.x, b.y, w2 / 2, 0, Math.PI * 2); ctx.fill();
}
function drawPuppet(ctx, pose, w, h, tSec) {
  drawBackground(ctx, w, h);
  if (!pose) pose = H.dancePose("bounce", tSec);
  function P(j) { var p = pose[j]; return p ? { x: p.x * w, y: p.y * h } : null; }
  var nose = P("nose"), lSh = P("leftShoulder"), rSh = P("rightShoulder");
  var lEl = P("leftElbow"), rEl = P("rightElbow"), lWr = P("leftWrist"), rWr = P("rightWrist");
  var lHip = P("leftHip"), rHip = P("rightHip"), lKn = P("leftKnee"), rKn = P("rightKnee");
  var lAn = P("leftAnkle"), rAn = P("rightAnkle");
  if (!lSh || !rSh || !lHip || !rHip) return;
  var shC = { x: (lSh.x + rSh.x) / 2, y: (lSh.y + rSh.y) / 2 };
  var hipC = { x: (lHip.x + rHip.x) / 2, y: (lHip.y + rHip.y) / 2 };
  var shW = Math.hypot(rSh.x - lSh.x, rSh.y - lSh.y);
  var thighW = Math.max(24, shW * 0.34), shinW = thighW * 0.84;
  var upperArmW = Math.max(22, shW * 0.30), foreArmW = upperArmW * 0.82;
  /* floor shadow under the feet */
  var footY = Math.max(lAn ? lAn.y : 0, rAn ? rAn.y : 0);
  ctx.fillStyle = "rgba(0,0,0,.25)";
  ctx.beginPath(); ctx.ellipse(hipC.x, Math.min(h * 0.97, footY + shW * 0.14), shW * 0.95, h * 0.016, 0, 0, Math.PI * 2); ctx.fill();
  /* legs: trousers, then shoes */
  limbSeg(ctx, lHip, lKn, thighW, shinW, TROUSERS);
  limbSeg(ctx, lKn, lAn, shinW, shinW * 0.8, TROUSERS);
  limbSeg(ctx, rHip, rKn, thighW, shinW, TROUSERS);
  limbSeg(ctx, rKn, rAn, shinW, shinW * 0.8, TROUSERS);
  [lAn, rAn].forEach(function (an) {
    if (!an) return;
    ctx.fillStyle = SHOE;
    ctx.beginPath(); ctx.ellipse(an.x + thighW * 0.18, an.y, thighW * 0.78, thighW * 0.34, 0, 0, Math.PI * 2); ctx.fill();
  });
  /* torso: a filled, slightly tapered shirt shape, stroked thick in the
     same colour so the silhouette rounds off */
  var sL = { x: shC.x + (lSh.x - shC.x) * 1.28, y: shC.y + (lSh.y - shC.y) * 1.28 };
  var sR = { x: shC.x + (rSh.x - shC.x) * 1.28, y: shC.y + (rSh.y - shC.y) * 1.28 };
  var hL = { x: hipC.x + (lHip.x - hipC.x) * 1.4, y: hipC.y + (lHip.y - hipC.y) * 1.4 };
  var hR = { x: hipC.x + (rHip.x - hipC.x) * 1.4, y: hipC.y + (rHip.y - hipC.y) * 1.4 };
  ctx.fillStyle = bodyColor;
  ctx.strokeStyle = bodyColor;
  ctx.lineWidth = thighW * 0.55; ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(sL.x, sL.y);
  ctx.quadraticCurveTo((sL.x + hL.x) / 2 - shW * 0.05, (sL.y + hL.y) / 2, hL.x, hL.y);
  ctx.lineTo(hR.x, hR.y);
  ctx.quadraticCurveTo((sR.x + hR.x) / 2 + shW * 0.05, (sR.y + hR.y) / 2, sR.x, sR.y);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  /* arms: shirt sleeves, skin forearms, round hands */
  limbSeg(ctx, lSh, lEl, upperArmW, foreArmW, bodyColor);
  limbSeg(ctx, lEl, lWr, foreArmW, foreArmW * 0.8, SKIN);
  limbSeg(ctx, rSh, rEl, upperArmW, foreArmW, bodyColor);
  limbSeg(ctx, rEl, rWr, foreArmW, foreArmW * 0.8, SKIN);
  [lWr, rWr].forEach(function (wr) {
    if (!wr) return;
    ctx.fillStyle = SKIN;
    ctx.beginPath(); ctx.arc(wr.x, wr.y, foreArmW * 0.62, 0, Math.PI * 2); ctx.fill();
  });
  /* neck + head (the head is ~35% bigger than v1's stickman) */
  var headR = Math.max(40, shW * 0.84);
  var headC = nose ? { x: nose.x, y: nose.y + headR * 0.22 } : { x: shC.x, y: shC.y - headR * 1.15 };
  limbSeg(ctx, shC, { x: headC.x, y: headC.y + headR * 0.55 }, headR * 0.36, headR * 0.30, SKIN);
  lastPuppetMetrics = { headR: headR, shW: shW };
  ctx.save();
  ctx.beginPath(); ctx.arc(headC.x, headC.y, headR, 0, Math.PI * 2); ctx.clip();
  if (faceImg) ctx.drawImage(faceImg, headC.x - headR, headC.y - headR, headR * 2, headR * 2);
  else {
    ctx.fillStyle = "#ffd9a0"; ctx.fillRect(headC.x - headR, headC.y - headR, headR * 2, headR * 2);
    ctx.fillStyle = "#111827";
    ctx.beginPath(); ctx.arc(headC.x - headR * 0.35, headC.y - headR * 0.15, headR * 0.09, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(headC.x + headR * 0.35, headC.y - headR * 0.15, headR * 0.09, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#111827"; ctx.lineWidth = headR * 0.07;
    ctx.beginPath(); ctx.arc(headC.x, headC.y + headR * 0.15, headR * 0.45, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = "#ffffff"; ctx.lineWidth = Math.max(4, headR * 0.07);
  ctx.beginPath(); ctx.arc(headC.x, headC.y, headR, 0, Math.PI * 2); ctx.stroke();
}

/* --- cut-out dancer drawing ---
   The whole cut-out picture moves as one piece: its hip anchor follows
   the dancer's hip centre, its height follows the dancer's body height,
   it tilts with the shoulder line and hops a little when knees bend. */
function drawCutoutDancer(ctx, pose, w, h) {
  drawBackground(ctx, w, h);
  if (!cutout) {
    ctx.fillStyle = "rgba(255,255,255,.88)";
    ctx.font = "700 32px system-ui, sans-serif"; ctx.textAlign = "center";
    ctx.fillText("Upload a photo above", w / 2, h / 2 - 24);
    ctx.font = "600 26px system-ui, sans-serif";
    ctx.fillText("and you'll be cut out to dance here", w / 2, h / 2 + 24);
    return;
  }
  var m = H.rootMotionFromPose(pose);
  if (m) curRoot = H.lerpRootMotion(curRoot, m, 0.35);
  if (!curRoot) curRoot = { x: 0.5, y: 0.52, scale: 1, tilt: 0, bounce: 0 };
  var span = Math.max(0.08, cutout.footY - cutout.topY);
  var dh = (curRoot.scale * h * 0.86) / span;
  var dw = dh * (cutout.canvas.width / cutout.canvas.height);
  /* a framed photo is fully opaque, so keep it inside the stage width;
     a real cut-out is mostly transparent and may safely overflow */
  if (cutout.framed && dw > w * 0.96) {
    dw = w * 0.96;
    dh = dw * (cutout.canvas.height / cutout.canvas.width);
  }
  var hx = curRoot.x * w;
  var hy = curRoot.y * h - curRoot.bounce * h * 0.035;
  /* shadow under the feet */
  var feetY = hy + (cutout.footY - cutout.hipY) * dh;
  ctx.fillStyle = "rgba(0,0,0,.25)";
  ctx.beginPath(); ctx.ellipse(hx, Math.min(h * 0.985, feetY + dh * 0.012), dw * 0.30, h * 0.014, 0, 0, Math.PI * 2); ctx.fill();
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(curRoot.tilt * 0.9);
  ctx.drawImage(cutout.canvas, -cutout.hipX * dw, -cutout.hipY * dh, dw, dh);
  ctx.restore();
}

function puppetFrame(now) {
  var tSec = (now - danceStart) / 1000;
  var target = null;
  if (motionSource === "video" && poseVideo && pupVideoEl.readyState >= 2 && !pupVideoEl.paused) {
    if (!pupPoseBusy) {
      pupPoseBusy = true;
      var ts = Math.max(pupLastTs + 1, Math.round(pupVideoEl.currentTime * 1000));
      pupLastTs = ts;
      try {
        var res = poseVideo.detectForVideo(pupVideoEl, ts);
        var lm = res && res.landmarks && res.landmarks[0];
        if (lm) pupPose = H.landmarksToPose(lm);
      } catch (e) { /* transient */ }
      pupPoseBusy = false;
    }
    target = pupPose;
  } else if (motionSource === "dance") {
    target = H.dancePose(danceId, tSec);
  }
  if (target) curPose = H.lerpPose(curPose, target, motionSource === "dance" ? 0.55 : 0.35);
  if (puppetMode === "cutout") drawCutoutDancer(sctx, curPose, stage.width, stage.height);
  else drawPuppet(sctx, curPose, stage.width, stage.height, tSec);
  if (motionSource === "video" && $("chkPip").checked && pupVideoEl.readyState >= 2) {
    var pw = 216, ph = pw * (pupVideoEl.videoHeight / Math.max(1, pupVideoEl.videoWidth));
    sctx.drawImage(pupVideoEl, stage.width - pw - 18, stage.height - ph - 18, pw, ph);
    sctx.strokeStyle = "rgba(255,255,255,.7)"; sctx.lineWidth = 3;
    sctx.strokeRect(stage.width - pw - 18, stage.height - ph - 18, pw, ph);
  }
  requestAnimationFrame(puppetFrame);
}
setPuppetMode(puppetMode);
requestAnimationFrame(puppetFrame);
wireRecordButton($("btnPupRecord"), stage, $("pupRecStatus"), $("pupPreviewWrap"), $("pupPreview"), $("pupDownload"), "trendlab-puppet");

/* ================= COPY-CAM ================= */
var ccCanvas = $("ccCanvas"), ccx = ccCanvas.getContext("2d");
var ccTrend = $("ccTrendVideo"), ccCam = $("ccCamVideo");
var ccCamStream = null;
var ccPoseTrend = null, ccPoseCam = null, ccFrame = 0;
var ccScoreReady = false, ccScoreNoteShown = false;

$("btnCcTrend").addEventListener("click", function () { $("ccTrendFile").click(); });
$("ccTrendFile").addEventListener("change", function () {
  var f = this.files && this.files[0]; if (!f) return;
  ccTrend.src = URL.createObjectURL(f);
  ccTrend.play().catch(function () {});
  $("ccStatus").textContent = "Trend loaded. Start your camera and dance along — you are on the right.";
  getPoseLandmarker("VIDEO").then(function () {
    ccScoreReady = true;
    $("ccScoreLabel").textContent = "move-match score (pose engine on)";
  }).catch(function () {
    $("ccScoreLabel").textContent = "score unavailable — the pose engine couldn't load; recording still works";
  });
});
$("btnCcCam").addEventListener("click", function () {
  if (ccCamStream) {
    ccCamStream.getTracks().forEach(function (t) { t.stop(); });
    ccCamStream = null; ccCam.srcObject = null;
    this.textContent = "Start camera";
    return;
  }
  var btn = this;
  navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false }).then(function (stream) {
    ccCamStream = stream; ccCam.srcObject = stream;
    ccCam.play().catch(function () {});
    btn.textContent = "Stop camera";
    $("ccStatus").textContent = "Camera on. Hit Record when you're ready.";
    getPoseLandmarker("VIDEO").then(function () {
      ccScoreReady = true;
      $("ccScoreLabel").textContent = "move-match score (pose engine on)";
    }).catch(function () {
      $("ccScoreLabel").textContent = "score unavailable — the pose engine couldn't load; recording still works";
    });
  }).catch(function () {
    $("ccStatus").textContent = "Camera couldn't be started — permission denied or no camera found. You can still record the trend side alone.";
  });
});

function drawCover(ctx, video, x, y, w, h, mirror) {
  if (!video || video.readyState < 2 || !video.videoWidth) {
    ctx.fillStyle = "#05060f"; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = "#a5a9d6"; ctx.font = "600 26px system-ui, sans-serif"; ctx.textAlign = "center";
    ctx.fillText("waiting…", x + w / 2, y + h / 2);
    return;
  }
  var s = Math.max(w / video.videoWidth, h / video.videoHeight);
  var dw = video.videoWidth * s, dh = video.videoHeight * s;
  ctx.save();
  if (mirror) { ctx.translate(x + w, y); ctx.scale(-1, 1); ctx.drawImage(video, (w - dw) / 2, (h - dh) / 2, dw, dh); }
  else ctx.drawImage(video, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  ctx.restore();
}

function ccDetect(video, which) {
  if (!poseVideo || video.readyState < 2) return;
  try {
    var res = poseVideo.detectForVideo(video, performance.now());
    var lm = res && res.landmarks && res.landmarks[0];
    if (lm) { var p = H.landmarksToPose(lm); if (p) { if (which === "trend") ccPoseTrend = p; else ccPoseCam = p; } }
  } catch (e) { /* timestamps must rise; skip a frame */ }
}

function ccFrameLoop() {
  var w = ccCanvas.width, h = ccCanvas.height, half = w / 2;
  drawCover(ccx, ccTrend, 0, 0, half, h, false);
  drawCover(ccx, ccCam, half, 0, half, h, true);
  ccx.fillStyle = "rgba(255,255,255,.85)";
  ccx.fillRect(half - 2, 0, 4, h);
  ccx.font = "700 24px system-ui, sans-serif"; ccx.textAlign = "left";
  ccx.fillText("TREND", 18, 38);
  ccx.fillText("YOU", half + 18, 38);
  ccFrame++;
  if (ccScoreReady && poseVideo && ccFrame % 3 === 0) {
    ccDetect(ccTrend, "trend");
    ccDetect(ccCam, "cam");
    var s = H.poseScore(ccPoseTrend, ccPoseCam);
    if (s != null) $("ccScore").textContent = s + "%";
    else if (!ccScoreNoteShown) { ccScoreNoteShown = true; $("ccScore").textContent = "–"; }
  }
  requestAnimationFrame(ccFrameLoop);
}
requestAnimationFrame(ccFrameLoop);
wireRecordButton($("btnCcRecord"), ccCanvas, $("ccRecStatus"), $("ccPreviewWrap"), $("ccPreview"), $("ccDownload"), "trendlab-copycam");

/* ================= PHOTO EDITOR ================= */
var edCanvas = $("edCanvas"), ectx = edCanvas.getContext("2d");
var edImg = null;                 // source Image
var edFilter = Object.assign({}, H.NEUTRAL_FILTER);
var edRot = 0;                    // quarter turns clockwise
var edFlipH = false, edFlipV = false;
var edCrop = { x: 0.05, y: 0.05, w: 0.9, h: 0.9 };
var edAspect = null;              // null = free
var edText = { text: "", x: 0.5, y: 0.85, size: 7, color: "#ffffff" };
var ED_MAXW = 1080;

var SLIDERS = [
  { key: "brightness", label: "Brightness", min: 20, max: 200 },
  { key: "contrast", label: "Contrast", min: 20, max: 200 },
  { key: "saturate", label: "Saturation", min: 0, max: 250 },
  { key: "hue", label: "Hue shift", min: -180, max: 180 },
  { key: "sepia", label: "Sepia", min: 0, max: 100 },
  { key: "grayscale", label: "Greyscale", min: 0, max: 100 },
  { key: "blur", label: "Blur", min: 0, max: 10 }
];
var slidersEl = $("edSliders");
SLIDERS.forEach(function (s) {
  var row = document.createElement("div");
  row.className = "sliderRow";
  row.innerHTML = "<span>" + s.label + "</span>";
  var input = document.createElement("input");
  input.type = "range"; input.min = s.min; input.max = s.max; input.value = edFilter[s.key];
  input.id = "sl-" + s.key;
  var out = document.createElement("output");
  out.textContent = edFilter[s.key];
  input.addEventListener("input", function () {
    edFilter[s.key] = Number(input.value);
    out.textContent = input.value;
    document.querySelectorAll(".filterchip").forEach(function (c) { c.classList.remove("on"); });
    edRender();
  });
  row.appendChild(input); row.appendChild(out);
  slidersEl.appendChild(row);
});
function syncSliders() {
  SLIDERS.forEach(function (s) {
    var input = $("sl-" + s.key);
    input.value = edFilter[s.key];
    input.nextSibling.textContent = edFilter[s.key];
  });
}
var FILTER_NAMES = { original: "Original", vintage: "Vintage", bw: "B&W", warm: "Warm", cool: "Cool", pop: "Pop", fade: "Fade", dramatic: "Dramatic" };
Object.keys(H.FILTER_PRESETS).forEach(function (name) {
  var b = document.createElement("button");
  b.type = "button"; b.className = "filterchip ghost" + (name === "original" ? " on" : "");
  b.dataset.filter = name; b.textContent = FILTER_NAMES[name] || name;
  b.addEventListener("click", function () {
    document.querySelectorAll(".filterchip").forEach(function (c) { c.classList.toggle("on", c === b); });
    edFilter = Object.assign({}, H.FILTER_PRESETS[name]);
    syncSliders(); edRender();
  });
  $("filterChips").appendChild(b);
});

/* rotated source dimensions */
function edSrcDims() {
  var w = edImg.naturalWidth, h = edImg.naturalHeight;
  return edRot % 2 === 0 ? { w: w, h: h } : { w: h, h: w };
}
/* draw the (rotated/flipped/filtered) cropped source into ctx at dw×dh */
function edDrawInto(ctx, dw, dh) {
  var dims = edSrcDims();
  var src = H.fracToSource(edCrop, dims.w, dims.h);
  var tmp = edDrawInto._tmp || (edDrawInto._tmp = document.createElement("canvas"));
  tmp.width = dims.w; tmp.height = dims.h;
  var tctx = tmp.getContext("2d");
  tctx.save();
  tctx.translate(dims.w / 2, dims.h / 2);
  tctx.rotate(edRot * Math.PI / 2);
  tctx.scale(edFlipH ? -1 : 1, edFlipV ? -1 : 1);
  tctx.drawImage(edImg, -edImg.naturalWidth / 2, -edImg.naturalHeight / 2);
  tctx.restore();
  ctx.save();
  ctx.filter = H.buildFilter(edFilter);
  ctx.drawImage(tmp, src.sx, src.sy, src.sw, src.sh, 0, 0, dw, dh);
  ctx.restore();
  if (edText.text) {
    ctx.fillStyle = edText.color;
    ctx.font = "800 " + Math.round(dh * edText.size / 100) + "px system-ui, sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.lineWidth = Math.max(2, dh * edText.size / 400);
    ctx.strokeStyle = "rgba(0,0,0,.45)";
    var tx = edText.x * dw, ty = edText.y * dh;
    ctx.strokeText(edText.text, tx, ty);
    ctx.fillText(edText.text, tx, ty);
  }
}
function edRender() {
  if (!edImg) return;
  var dims = edSrcDims();
  var src = H.fracToSource(edCrop, dims.w, dims.h);
  var scale = Math.min(1, ED_MAXW / src.sw);
  edCanvas.width = Math.max(2, Math.round(src.sw * scale));
  edCanvas.height = Math.max(2, Math.round(edCanvas.width * src.sh / src.sw));
  edDrawInto(ectx, edCanvas.width, edCanvas.height);
  edPaintCrop();
}
function edPaintCrop() {
  if (!edImg) return;
  var wrap = $("edWrap"), box = $("cropBox");
  var r = edCanvas.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
  if (!r.width) return;
  box.style.display = "";
  box.style.left = (r.left - wr.left + edCrop.x * r.width) + "px";
  box.style.top = (r.top - wr.top + edCrop.y * r.height) + "px";
  box.style.width = (edCrop.w * r.width) + "px";
  box.style.height = (edCrop.h * r.height) + "px";
}
window.addEventListener("resize", edPaintCrop);

function edLoad(img) {
  edImg = img;
  edRot = 0; edFlipH = false; edFlipV = false;
  edCrop = { x: 0.05, y: 0.05, w: 0.9, h: 0.9 };
  edFilter = Object.assign({}, H.NEUTRAL_FILTER);
  document.querySelectorAll(".filterchip").forEach(function (c) { c.classList.toggle("on", c.dataset.filter === "original"); });
  syncSliders();
  $("edWrap").style.display = "";
  $("edControls").style.display = "";
  $("edStatus").textContent = "Photo loaded (" + img.naturalWidth + "×" + img.naturalHeight + "). The preview shows the cropped area — the download keeps full resolution.";
  edRender();
}
$("btnEdPick").addEventListener("click", function () { $("edFile").click(); });
$("edFile").addEventListener("change", function () {
  var f = this.files && this.files[0]; if (!f) return;
  var img = new Image();
  img.onload = function () { edLoad(img); };
  img.src = URL.createObjectURL(f);
});
$("btnEdSample").addEventListener("click", function () {
  var img = new Image();
  img.onload = function () { edLoad(img); };
  img.onerror = function () { $("edStatus").textContent = "The sample photo couldn't be loaded."; };
  img.src = "sample.jpg";
});
$("btnEdReset").addEventListener("click", function () {
  edFilter = Object.assign({}, H.NEUTRAL_FILTER); syncSliders(); edRender();
});
$("btnRotate").addEventListener("click", function () { edRot = (edRot + 1) % 4; edRender(); });
$("btnFlipH").addEventListener("click", function () { edFlipH = !edFlipH; edRender(); });
$("btnFlipV").addEventListener("click", function () { edFlipV = !edFlipV; edRender(); });
document.querySelectorAll(".croppreset").forEach(function (b) {
  b.addEventListener("click", function () {
    edAspect = b.dataset.aspect === "" ? null : Number(b.dataset.aspect);
    var dims = edSrcDims();
    edCrop = H.clampCrop(edCrop, dims.w, dims.h, edAspect);
    edRender();
  });
});
$("btnCropReset").addEventListener("click", function () {
  edCrop = { x: 0, y: 0, w: 1, h: 1 }; edAspect = null; edRender();
});
$("txtInput").addEventListener("input", function () { edText.text = this.value; edRender(); });
$("txtColor").addEventListener("input", function () { edText.color = this.value; edRender(); });
$("txtSize").addEventListener("input", function () { edText.size = Number(this.value); edRender(); });
$("btnEdDownload").addEventListener("click", function () {
  if (!edImg) return;
  var dims = edSrcDims();
  var src = H.fracToSource(edCrop, dims.w, dims.h);
  var out = document.createElement("canvas");
  out.width = src.sw; out.height = src.sh;
  edDrawInto(out.getContext("2d"), out.width, out.height);
  var a = document.createElement("a");
  a.href = out.toDataURL("image/png");
  a.download = "trendlab-photo.png";
  a.click();
  $("edStatus").textContent = "Saved at " + out.width + "×" + out.height + " — check your downloads.";
});

/* --- crop box dragging (fractions of the rotated source) --- */
(function () {
  var box = $("cropBox"), handle = $("cropHandle");
  var drag = null;
  function fracFromEvent(e) {
    var r = edCanvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  }
  box.addEventListener("pointerdown", function (e) {
    if (e.target === handle) return;
    var f = fracFromEvent(e);
    drag = { mode: "move", dx: f.x - edCrop.x, dy: f.y - edCrop.y };
    box.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  handle.addEventListener("pointerdown", function (e) {
    drag = { mode: "size" };
    handle.setPointerCapture(e.pointerId);
    e.preventDefault(); e.stopPropagation();
  });
  window.addEventListener("pointermove", function (e) {
    if (!drag || !edImg) return;
    var f = fracFromEvent(e), dims = edSrcDims();
    if (drag.mode === "move") {
      edCrop.x = f.x - drag.dx; edCrop.y = f.y - drag.dy;
    } else {
      edCrop.w = Math.max(0.08, f.x - edCrop.x);
      edCrop.h = Math.max(0.08, f.y - edCrop.y);
    }
    edCrop = H.clampCrop(edCrop, dims.w, dims.h, drag.mode === "size" ? edAspect : null);
    if (drag.mode === "move") edCrop = H.clampCrop(edCrop, dims.w, dims.h, edAspect);
    edPaintCrop();
  });
  window.addEventListener("pointerup", function () {
    if (drag) { drag = null; edRender(); }
  });
  /* drag the text overlay */
  var textDrag = false;
  edCanvas.addEventListener("pointerdown", function (e) {
    if (!edText.text) return;
    var r = edCanvas.getBoundingClientRect();
    var fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
    if (Math.abs(fx - edText.x) < 0.25 && Math.abs(fy - edText.y) < 0.12) {
      textDrag = true; edCanvas.setPointerCapture(e.pointerId); e.preventDefault();
    }
  });
  edCanvas.addEventListener("pointermove", function (e) {
    if (!textDrag) return;
    var r = edCanvas.getBoundingClientRect();
    edText.x = Math.max(0.02, Math.min(0.98, (e.clientX - r.left) / r.width));
    edText.y = Math.max(0.02, Math.min(0.98, (e.clientY - r.top) / r.height));
    edRender();
  });
  edCanvas.addEventListener("pointerup", function () { textDrag = false; });
})();

/* test hooks (used by the headless checks; harmless in production) */
window.__trendlab = {
  helpers: H,
  getPoseLandmarker: getPoseLandmarker,
  getFaceDetector: getFaceDetector,
  getImageSegmenter: getImageSegmenter,
  puppet: {
    setMode: setPuppetMode,
    mode: function () { return puppetMode; },
    metrics: function () { return lastPuppetMetrics; },
    cutoutState: function () {
      return {
        has: !!cutout,
        framed: !!(cutout && cutout.framed),
        busy: cutoutBusy,
        root: curRoot ? { x: curRoot.x, y: curRoot.y, scale: curRoot.scale, tilt: curRoot.tilt, bounce: curRoot.bounce } : null,
        status: $("cutoutStatus").textContent
      };
    }
  },
  editor: {
    load: edLoad,
    setFilter: function (name) { edFilter = Object.assign({}, H.FILTER_PRESETS[name]); syncSliders(); edRender(); },
    state: function () { return { filter: edFilter, crop: edCrop, canvasW: edCanvas.width, canvasH: edCanvas.height }; }
  }
};
