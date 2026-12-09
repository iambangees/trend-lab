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
var mpVision = null, mpFileset = null, mpLoading = null;
var poseVideo = null, poseImage = null, faceDet = null;
var poseFailed = false, faceFailed = false;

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

function loadFacePhoto(img) {
  faceSrc = img;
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
    $("faceSliders").style.display = "";
  }).catch(function () {
    applyManualFace();
    $("faceSliders").style.display = "";
    $("faceStatus").textContent = "The face-finder couldn't load (it downloads once from a CDN). Centre crop is on — frame your face with the sliders below.";
  });
}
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
function drawBackground(ctx, w, h) {
  if (bgStyle.type === "grad") {
    var g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, bgStyle.from); g.addColorStop(1, bgStyle.to);
    ctx.fillStyle = g;
  } else ctx.fillStyle = bgStyle.color;
  ctx.fillRect(0, 0, w, h);
}
function seg(ctx, a, b, width, color) {
  if (!a || !b) return;
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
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
  var limb = Math.max(14, shW * 0.20), torsoW = Math.max(20, shW * 0.46);
  /* floor shadow */
  ctx.fillStyle = "rgba(0,0,0,.25)";
  ctx.beginPath(); ctx.ellipse(hipC.x, h * 0.965, shW * 0.9, h * 0.016, 0, 0, Math.PI * 2); ctx.fill();
  /* legs */
  seg(ctx, lHip, lKn, limb, bodyColor); seg(ctx, lKn, lAn, limb, bodyColor);
  seg(ctx, rHip, rKn, limb, bodyColor); seg(ctx, rKn, rAn, limb, bodyColor);
  /* torso */
  seg(ctx, shC, hipC, torsoW, bodyColor);
  /* arms */
  seg(ctx, lSh, lEl, limb, bodyColor); seg(ctx, lEl, lWr, limb, bodyColor);
  seg(ctx, rSh, rEl, limb, bodyColor); seg(ctx, rEl, rWr, limb, bodyColor);
  /* neck + head */
  var headR = Math.max(30, shW * 0.62);
  var headC = nose ? { x: nose.x, y: nose.y + headR * 0.25 } : { x: shC.x, y: shC.y - headR * 1.1 };
  seg(ctx, shC, headC, limb * 0.8, bodyColor);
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
  drawPuppet(sctx, curPose, stage.width, stage.height, tSec);
  if (motionSource === "video" && $("chkPip").checked && pupVideoEl.readyState >= 2) {
    var pw = 216, ph = pw * (pupVideoEl.videoHeight / Math.max(1, pupVideoEl.videoWidth));
    sctx.drawImage(pupVideoEl, stage.width - pw - 18, stage.height - ph - 18, pw, ph);
    sctx.strokeStyle = "rgba(255,255,255,.7)"; sctx.lineWidth = 3;
    sctx.strokeRect(stage.width - pw - 18, stage.height - ph - 18, pw, ph);
  }
  requestAnimationFrame(puppetFrame);
}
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
  editor: {
    load: edLoad,
    setFilter: function (name) { edFilter = Object.assign({}, H.FILTER_PRESETS[name]); syncSliders(); edRender(); },
    state: function () { return { filter: edFilter, crop: edCrop, canvasW: edCanvas.width, canvasH: edCanvas.height }; }
  }
};
