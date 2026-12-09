/* TrendLab — Node unit tests for the pure helpers. */
const H = require("./site/helpers.js");
let pass = 0, fail = 0;
function ok(name, cond) {
  if (cond) { pass++; } else { fail++; console.log("FAIL:", name); }
}
function near(a, b, eps) { return Math.abs(a - b) <= (eps || 1e-9); }

/* --- landmarksToPose --- */
const lms = [];
for (let i = 0; i < 33; i++) lms.push({ x: 0.5, y: 0.5, visibility: 0.9 });
lms[0] = { x: 0.4, y: 0.2, visibility: 0.95 };       // nose
lms[11] = { x: 0.35, y: 0.3, visibility: 0.9 };      // left shoulder
const pose = H.landmarksToPose(lms);
ok("landmarksToPose returns pose", !!pose);
ok("landmarksToPose mirrors x", near(pose.nose.x, 0.6));
ok("landmarksToPose keeps y", near(pose.nose.y, 0.2));
ok("landmarksToPose keeps visibility", near(pose.nose.v, 0.95));
ok("landmarksToPose null on empty", H.landmarksToPose([]) === null && H.landmarksToPose(null) === null);

/* --- lerpPose --- */
const a = { nose: { x: 0, y: 0, v: 1 } }, b = { nose: { x: 1, y: 0.5, v: 1 } };
const lp = H.lerpPose(a, b, 0.5);
ok("lerpPose midpoint", near(lp.nose.x, 0.5) && near(lp.nose.y, 0.25));
ok("lerpPose from null clones target", near(H.lerpPose(null, b, 0.3).nose.x, 1));
ok("lerpPose to null clones prev", near(H.lerpPose(a, null, 0.3).nose.x, 0));
ok("lerpPose does not mutate inputs", a.nose.x === 0 && b.nose.x === 1);

/* --- normalizePose + poseScore --- */
const p1 = H.basePose();
ok("normalizePose works on base pose", !!H.normalizePose(p1));
ok("identical poses score 100", H.poseScore(p1, H.clonePose(p1)) === 100);
const pShifted = H.clonePose(p1);
Object.keys(pShifted).forEach(k => { pShifted[k].x += 0.2; pShifted[k].y -= 0.1; });
ok("score is translation invariant", H.poseScore(p1, pShifted) === 100);
const pScaled = H.clonePose(p1);
Object.keys(pScaled).forEach(k => { pScaled[k].x = 0.5 + (pScaled[k].x - 0.5) * 2; pScaled[k].y = 0.52 + (pScaled[k].y - 0.52) * 2; });
ok("score is scale invariant", H.poseScore(p1, pScaled) === 100);
const pDiff = H.clonePose(p1);
pDiff.leftWrist = { x: 0.9, y: 0.05, v: 1 }; pDiff.rightWrist = { x: 0.1, y: 0.05, v: 1 };
pDiff.leftAnkle = { x: 0.1, y: 0.4, v: 1 }; pDiff.rightAnkle = { x: 0.9, y: 0.4, v: 1 };
const sDiff = H.poseScore(p1, pDiff);
ok("very different pose scores low", sDiff !== null && sDiff < 70);
ok("poseScore null without hips/shoulders", H.poseScore({ nose: { x: 0, y: 0, v: 1 } }, p1) === null);

/* --- choreography --- */
["bounce", "wave", "shuffle"].forEach(id => {
  const d0 = H.dancePose(id, 0), d1 = H.dancePose(id, 0.7), d2 = H.dancePose(id, 1.93);
  ok(id + " returns all joints", H.JOINTS.every(j => d0[j] && isFinite(d0[j].x) && isFinite(d0[j].y)));
  ok(id + " joints stay in frame", H.JOINTS.every(j => d1[j].x >= -0.05 && d1[j].x <= 1.05 && d1[j].y >= -0.05 && d1[j].y <= 1.05));
  const moved = H.JOINTS.some(j => Math.abs(d0[j].x - d2[j].x) > 0.005 || Math.abs(d0[j].y - d2[j].y) > 0.005);
  ok(id + " actually moves over time", moved);
});
const wv = H.dancePose("wave", 0.3);
ok("wave raises the right wrist above the shoulder", wv.rightWrist.y < wv.rightShoulder.y);
ok("unknown dance falls back to bounce", JSON.stringify(H.dancePose("nope", 0.4)) === JSON.stringify(H.dancePose("bounce", 0.4)));

/* --- face crops --- */
const fc = H.faceCropFromBox({ x: 400, y: 200, w: 200, h: 240 }, 1000, 1000);
ok("faceCrop is square", fc.w === fc.h);
ok("faceCrop inside image", fc.x >= 0 && fc.y >= 0 && fc.x + fc.w <= 1000 && fc.y + fc.h <= 1000);
ok("faceCrop bigger than the face box", fc.w > 240);
const fcEdge = H.faceCropFromBox({ x: 0, y: 0, w: 300, h: 300 }, 800, 600);
ok("faceCrop clamps at edges", fcEdge.x === 0 && fcEdge.y === 0 && fcEdge.x + fcEdge.w <= 800 && fcEdge.y + fcEdge.h <= 600);
const mc = H.manualFaceCrop(0.5, 0.4, 0.62, 1120, 2240);
ok("manualFaceCrop square + inside", mc.w === mc.h && mc.x >= 0 && mc.y >= 0 && mc.x + mc.w <= 1120 && mc.y + mc.h <= 2240);
ok("manualFaceCrop size follows fraction", near(mc.w, Math.round(1120 * 0.62), 2));

/* --- filters --- */
ok("neutral filter string", H.buildFilter(H.NEUTRAL_FILTER) ===
  "brightness(100%) contrast(100%) saturate(100%) hue-rotate(0deg) sepia(0%) grayscale(0%) blur(0px)");
ok("bw preset is full grayscale", H.FILTER_PRESETS.bw.grayscale === 100);
ok("all presets build strings", Object.keys(H.FILTER_PRESETS).every(k => H.buildFilter(H.FILTER_PRESETS[k]).indexOf("brightness(") === 0));
ok("partial state merges with neutral", H.buildFilter({ brightness: 120 }).indexOf("brightness(120%)") === 0 &&
  H.buildFilter({ brightness: 120 }).indexOf("contrast(100%)") > 0);

/* --- crop math --- */
const fs = H.fracToSource({ x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, 1000, 800);
ok("fracToSource basic", fs.sx === 100 && fs.sy === 80 && fs.sw === 500 && fs.sh === 400);
const fs2 = H.fracToSource({ x: 0.9, y: 0.9, w: 0.5, h: 0.5 }, 1000, 800);
ok("fracToSource clamps inside", fs2.sx + fs2.sw <= 1000 && fs2.sy + fs2.sh <= 800 && fs2.sw >= 24);
const cc1 = H.clampCrop({ x: 0, y: 0, w: 0.9, h: 0.9 }, 1000, 1000, 1);
ok("clampCrop 1:1 on square image", near(cc1.w, cc1.h));
const cc2 = H.clampCrop({ x: 0.2, y: 0.2, w: 0.6, h: 0.6 }, 1600, 900, 0.5625);
ok("clampCrop 9:16 aspect holds", near((cc2.w * 1600) / (cc2.h * 900), 0.5625, 0.01));
ok("clampCrop keeps box inside", cc2.x + cc2.w <= 1.0001 && cc2.y + cc2.h <= 1.0001 && cc2.x >= 0 && cc2.y >= 0);
const cc3 = H.clampCrop({ x: 0.95, y: 0.95, w: 0.5, h: 0.5 }, 1000, 1000, null);
ok("clampCrop pulls overflow back", near(cc3.x, 0.5) && near(cc3.y, 0.5));

/* --- mime choice --- */
ok("chooseMime prefers mp4", H.chooseMime(["video/webm", "video/mp4"]) === "video/mp4");
ok("chooseMime falls to webm", H.chooseMime(["video/webm"]) === "video/webm");
ok("chooseMime empty when nothing supported", H.chooseMime([]) === "");
ok("extForMime", H.extForMime("video/mp4;codecs=avc1") === "mp4" && H.extForMime("video/webm") === "webm" && H.extForMime("") === "webm");

console.log(pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
