// The Engram Field, in WGSL (and transpiled cleanly to GLSL ES 300 by webgl.ts for iOS Safari).
// The heart beats serenely in velvet rose-orchid light; when RSB fires, the sky dims into velvet
// twilight, cosmic dust and non-recalled orbs part outward, and one warm champagne-amber lantern
// illuminates the recalled memory.
//
// Uniform lanes (U.v[n]); every position is in device pixels unless it says uv:
//  0 res.x res.y aspect dpr                   1 time dt breath reduced
//  2 cursor.xy cursorOn heat                  3 heart.xy unit idle
//  4 tapAge period keyAge wake                5 beat surge beatPh thinking
//  6 panelX(uv) calmMode gain narrow          7 lean.xy(uv) surgeGold orbCount
//  8 glassTop(uv) rsbScene rsbPulse rsbPhase  9-16 four threads: (a.uv b.uv) (head alpha colour -)
// 17-20 two quiet shooting stars at rest (18.zw = camPanUv, 20.z = camZoomDelta)
// 21 rsbMode rsbShockAge rsbFreeze rsbImportance
// 22 rsbAccent.rgb rsbEnergy                  23 introGold introShine heartPresence rsbDispersion
// 24 kerrXUv kerrYUv kerrRadiusUv kerrSpin    25 kerrMass edrPeak physarumMix counterfactualDim
// 26 rsbFocusXUv rsbFocusYUv rsbParting rsbBreathWave
// Cell: a = x y z rnd; c.w = 0 dust (screen uv), 1 heart (local units), 2 halo dust (local units)
// Orb:  a = x y radius alpha, b = rgb glow, c = gold swell focus teal
import { KERR_WGSL_HELPERS } from './kerr-composite';

const COMMON = /* wgsl */ `
struct Uni { v: array<vec4f, 27> }
@group(0) @binding(0) var<uniform> U: Uni;

fn toNdc(px: vec2f) -> vec2f { return vec2f(px.x / U.v[0].x * 2.0 - 1.0, 1.0 - px.y / U.v[0].y * 2.0); }
fn hash21(p: vec2f) -> f32 {
  var p3 = fract(vec3f(p.xyx) * 0.1031);
  p3 = p3 + dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
// 0 violet (your words), 1 champagne-gold (the past came back), 2 teal (another AI)
fn tone(k: f32) -> vec3f {
  if (k > 1.5) { return vec3f(0.30, 0.92, 0.80); }
  if (k > 0.5) { return vec3f(0.74, 0.56, 0.32); }
  return vec3f(0.74, 0.58, 0.98);
}
`;

const QUAD = /* wgsl */ `
fn quad(i: u32) -> vec2f {
  var q = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
                          vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  return q[i];
}
`;

const FULLSCREEN = /* wgsl */ `
struct FO { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn vsFull(@builtin(vertex_index) vi: u32) -> FO {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: FO;
  o.pos = vec4f(p[vi], 0.0, 1.0);
  o.uv = vec2f(p[vi].x * 0.5 + 0.5, 0.5 - p[vi].y * 0.5);
  return o;
}
`;

/** The heart and the dust: additive light sprites, stateless, driven by the uniforms. */
export const CELLS = COMMON + QUAD + /* wgsl */ `
struct Cell { a: vec4f, b: vec4f, c: vec4f }
@group(0) @binding(1) var<storage, read> cells: array<Cell>;
struct VO { @builtin(position) pos: vec4f, @location(0) q: vec2f, @location(1) col: vec3f }
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO {
  let c = cells[ii];
  let t = U.v[1].x;
  let dpr = U.v[0].w;
  let heart: vec2f = U.v[3].xy;
  let unit = U.v[3].z;
  let wake = U.v[4].w;
  let beat = U.v[5].x;
  let surge = U.v[5].y;
  let rsbScene = U.v[8].y;
  let rsbPulse = U.v[8].z;
  let rsbFreeze = U.v[21].z;
  let rsbImp = U.v[21].w;
  let rsbAcc: vec3f = U.v[22].xyz;
  let introGold = U.v[23].x;
  let introShine = U.v[23].y;
  let heartPresence = U.v[23].z;
  let focusUv: vec2f = U.v[26].xy;
  let rsbParting = U.v[26].z;
  let rsbBreath = U.v[26].w;
  let breathEnv = sin(clamp(rsbBreath, 0.0, 1.0) * 3.14159265);
  let motionDamp = 1.0 - 0.85 * rsbFreeze - 0.35 * rsbParting;
  var px: vec2f;
  var size: f32;
  var col: vec3f;
  if (c.c.w > 0.5 && c.c.w < 1.5) {
    // Serene, velvet rose-orchid volumetric Heart: atmospheric, saturated, and calm behind conversation text.
    var lp: vec2f = c.a.xy;
    let shellF = clamp(c.b.x, 0.0, 1.18);
    let arcU = clamp(c.b.y, 0.0, 1.0);
    let domeZ = c.b.z;
    let side = c.b.w;
    let tapAge = U.v[4].x;
    let period = max(0.5, U.v[4].y);
    let keyAge = U.v[4].z;
    let beatPh = U.v[5].z;
    let thinkLvl = U.v[5].w;
    let heat = U.v[2].w;
    let lean: vec2f = U.v[7].xy;
    let calm = 1.0 - U.v[1].w;

    // 1. Poised 3D volumetric sway + gentle silk currents.
    let swayAng = sin(t * 0.62) * 0.11 * calm * motionDamp;
    lp = vec2f(lp.x * cos(swayAng) + domeZ * sin(swayAng) * 0.024, lp.y) + lean * (0.26 + 0.44 * domeZ) * 0.38;

    let flowSpd = (0.95 + 1.05 * thinkLvl + 0.65 * rsbScene) * motionDamp;
    let flow = sin(lp.y * 8.0 + t * 0.84 * flowSpd + c.a.w * 6.28);
    let flow2 = cos(lp.x * 7.2 - t * 0.72 * flowSpd + c.a.w * 4.0);
    let vortexTang: vec2f = normalize(vec2f(-lp.y, lp.x) + vec2f(0.0001, 0.0001)) * side;
    let vortexAmt = sin(arcU * 14.0 - t * 3.2 * side + c.a.w * 6.28) * (0.0018 + 0.0036 * thinkLvl) * smoothstep(0.35, 0.90, shellF) * calm;
    lp = lp + vec2f(flow, flow2) * (0.0036 + 0.0016 * surge + 0.0035 * rsbScene * motionDamp) * calm + vortexTang * vortexAmt;

    // 2. Subtle, poised heartbeat.
    let normPh = clamp(beatPh / period, 0.0, 1.0);
    let lubD = (normPh - (0.05 + arcU * 0.10)) / 0.095;
    let dubD = (normPh - (0.25 + shellF * 0.07)) / 0.090;
    let lubWave = step(0.0, beatPh) * exp(-lubD * lubD);
    let dubWave = step(0.0, beatPh) * 0.68 * exp(-dubD * dubD);
    let lanternD = (shellF - (0.05 + normPh * 1.85)) / 0.36;
    let innerLantern = step(0.0, beatPh) * exp(-lanternD * lanternD) * exp(-normPh * 2.4);
    let sysPulse = lubWave * 0.0075 + dubWave * 0.0048;

    // 3. Calm keystroke listening warmth + interactive tap ripple.
    let keyEnv = step(0.0, keyAge) * exp(-max(0.0, keyAge) * 3.6);
    let synWave = pow(0.5 + 0.5 * sin(arcU * 12.0 + t * 5.8 + c.a.w * 6.28), 2.0);
    let keySpark = keyEnv * synWave * (0.30 + 0.50 * (1.0 - min(1.0, shellF)));
    let tapOn = step(0.0, tapAge);
    let tapD = (shellF - max(0.0, tapAge) * 1.55) * 4.0;
    let tapKick = tapOn * exp(-max(0.0, tapAge) * 2.1) * (0.24 + 0.52 * exp(-tapD * tapD));

    let uniDissolve = 1.0 - heartPresence;
    let scalePulse = (1.0 + sysPulse + 0.018 * surge + 0.022 * tapKick - 0.018 * rsbFreeze + 0.020 * rsbScene + 0.016 * breathEnv + 0.020 * introGold) * (1.0 + uniDissolve * 2.35);
    px = heart + vec2f(lp.x, -lp.y) * unit * scalePulse;
    // Slightly broader velvet sprite overlap for 9,216 particles so the Heart fuses into a seamless cloud.
    size = (3.62 + 0.09 * innerLantern + 0.07 * lubWave + 0.10 * keySpark + 0.20 * tapKick + 0.18 * surge + 0.14 * rsbScene + 0.14 * introGold) * dpr;

    // 4. Deep velvet rose-orchid & champagne-amber (dimmed resting core so it never glares behind text).
    let core = 1.0 - smoothstep(0.0, 0.88, shellF);
    let seamFix = 0.52 + 0.48 * smoothstep(0.0, 0.046, abs(c.a.x));
    let softEdge = pow(max(0.0, 1.0 - smoothstep(0.64, 1.14, shellF)), 1.45);
    let feather = (0.08 + 0.92 * softEdge) * (0.68 + 0.32 * domeZ) * seamFix;
    let vortexGlow = pow(0.5 + 0.5 * sin(arcU * 16.0 - t * 4.0 * side + c.a.w * 3.14), 3.0) * smoothstep(0.45, 0.88, shellF) * thinkLvl;
    let roseBase: vec3f = mix(vec3f(0.78, 0.08, 0.46), vec3f(0.90, 0.25, 0.62), 0.18 + 0.68 * core);
    let goldHeart: vec3f = mix(vec3f(0.70, 0.44, 0.18), vec3f(0.78, 0.58, 0.34), 0.30 + 0.54 * core);
    let baseHeart: vec3f = mix(roseBase, goldHeart, clamp(introGold, 0.0, 1.0));
    let beatGlowCol: vec3f = mix(vec3f(0.88, 0.28, 0.62), vec3f(0.74, 0.54, 0.30), max(0.20, introGold));
    let beatLantern: vec3f = beatGlowCol * (0.012 * innerLantern + 0.009 * lubWave + 0.006 * dubWave);
    let synCol: vec3f = mix(vec3f(0.86, 0.38, 0.74), vec3f(0.74, 0.54, 0.30), 0.45) * keySpark * 0.036;
    let thinkCol: vec3f = mix(vec3f(0.74, 0.54, 0.30), vec3f(0.42, 0.86, 0.80), 0.40) * vortexGlow * 0.075;
    let tapCol: vec3f = vec3f(0.74, 0.54, 0.30) * tapKick * 0.075;
    let goldVein: vec3f = vec3f(0.72, 0.50, 0.24) * surge * U.v[7].z * (0.055 + 0.048 * core);
    let modeTint: vec3f = mix(vec3f(0.68, 0.44, 0.18), rsbAcc, 0.20);
    // During Chiaroscuro RSB, the Heart hushes gently into a warm ember below the recalled memory stage.
    let rsbHush = 1.0 - 0.28 * rsbParting;
    let goldSuper: vec3f = mix(modeTint, vec3f(0.78, 0.58, 0.34), core * 0.45) * rsbScene * (0.026 + 0.022 * breathEnv + 0.014 * rsbPulse) * (0.72 + 0.28 * rsbImp);
    col = (baseHeart * (0.082 * rsbHush + 0.038 * surge + 0.028 * introGold) + beatLantern + synCol + thinkCol + tapCol + goldVein + goldSuper) * feather;
    col = col * smoothstep(0.0, 0.16, wake) * (1.0 + 0.08 * heat) * heartPresence * heartPresence;
  } else {
    var d: f32;
    let depth = c.a.z;
    let calm = 1.0 - U.v[1].w;
    let camPanUv: vec2f = U.v[18].zw;
    let camScale = clamp(1.0 + U.v[20].z, 0.5, 2.0);
    if (c.c.w > 1.5) {
      // Halo accretion field: quiet violet stardust spiral around the Heart, parting calmly during RSB.
      let r = length(c.a.xy);
      let baseA = atan2(c.a.y, c.a.x) + t * (0.095 + 0.028 * surge) / (0.38 + r) * calm * motionDamp;
      px = heart + vec2f(cos(baseA), -sin(baseA)) * r * unit * (1.0 + 0.005 * beat);
    } else {
      // Multi-parallax cosmic dust flowing gently across the sky + 0.35x Universe pan/zoom parallax.
      var uv: vec2f = fract(c.a.xy + vec2f(t * (0.0038 + 0.0048 * depth), -t * (0.0020 + 0.0024 * depth)) * calm * motionDamp);
      uv = uv + vec2f(sin(t * 0.16 + c.a.w * 40.0), cos(t * 0.13 + c.a.w * 31.0)) * 0.012 * calm * motionDamp;
      uv = uv + (U.v[2].xy / U.v[0].xy - 0.5) * (depth - 0.5) * 0.015 * U.v[2].z;
      let parUv: vec2f = fract((uv - vec2f(0.5, 0.5)) * mix(1.0, camScale, 0.55 + 0.45 * depth) + vec2f(0.5, 0.5) + camPanUv * (0.65 + 0.35 * depth));
      px = parUv * U.v[0].xy;
    }

    // Chiaroscuro dust parting around U.v[26].xy with a delicate champagne-amber clearing rim.
    let focusPx: vec2f = focusUv * U.v[0].xy;
    let clearPx = min(U.v[0].x, U.v[0].y) * 0.30;
    let toFocusPx: vec2f = px - focusPx;
    let dfPx = length(toFocusPx) + 0.001;
    let dirFocus: vec2f = toFocusPx / dfPx;
    let partedDf = sqrt(dfPx * dfPx + clearPx * clearPx);
    px = mix(px, focusPx + dirFocus * partedDf, rsbParting * calm);
    let dfNorm = distance(px, focusPx) / max(1.0, clearPx);
    let clearMask = mix(1.0, 0.24 + 0.76 * smoothstep(0.68, 1.14, dfNorm), rsbParting);
    let rimBand = exp(-pow((dfNorm - 1.03) * 4.4, 2.0)) * rsbParting;

    d = distance(px, heart) / unit;
    var exc = 0.0;
    let heat = U.v[2].w;
    let tapAgeDust = U.v[4].x;
    let periodDust = max(0.5, U.v[4].y);
    let beatPhDust = U.v[5].z;
    let beatWaveD = (d - (0.30 + clamp(beatPhDust / periodDust, 0.0, 1.0) * 0.95)) * 2.6;
    let haloBeatRipple = step(0.0, beatPhDust) * exp(-beatWaveD * beatWaveD) * exp(-d * 1.45) * 0.028;
    let tapWaveD = (d - (0.24 + max(0.0, tapAgeDust) * 1.65)) * 4.2;
    let tapHaloRing = step(0.0, tapAgeDust) * exp(-max(0.0, tapAgeDust) * 1.8) * exp(-tapWaveD * tapWaveD) * 0.24;
    let spark = step(0.978, hash21(vec2f(c.a.w * 97.0, floor(t * 4.2 + c.a.w * 7.0))));
    exc = exc + heat * (0.015 + 0.14 * spark) + haloBeatRipple + tapHaloRing + surge * 0.05 * exp(-d * d * 0.7) + rsbScene * 0.028 * breathEnv * exp(-dfNorm * dfNorm * 0.8);
    let tw = 0.35 + 0.65 * sin(t * (1.0 + c.a.w * 2.1) + c.a.w * 60.0);
    let near = exp(-d * d * 0.85);
    let seen = 1.0 - smoothstep(wake * 3.4 - 0.5, wake * 3.4, d);
    size = (0.65 + 1.08 * depth + 0.55 * exc + 0.26 * introShine * tw + 0.22 * rimBand) * dpr;
    let rsbDustCol: vec3f = mix(vec3f(0.88, 0.56, 0.22), rsbAcc, 0.20);
    let tint: vec3f = mix(mix(vec3f(0.64, 0.40, 0.95), vec3f(0.90, 0.46, 0.82), c.a.w), rsbDustCol, max(0.65 * rimBand, 0.68 * introShine));
    let amberRim: vec3f = rsbDustCol * (rimBand * (0.052 + 0.024 * tw + 0.022 * breathEnv) + surge * U.v[7].z * near * 0.032 + introShine * tw * (0.06 + 0.10 * depth));
    let uniCalm = 1.0 - (1.0 - heartPresence) * 0.35;
    let rsbSkyDim = 1.0 - 0.40 * rsbScene;
    let haloClear = mix(1.0, smoothstep(0.20, 0.46, d), step(1.5, c.c.w) * heartPresence);
    col = (tint * ((0.030 * tw * (0.4 + 0.6 * depth) + 0.032 * near * heartPresence * (1.0 + 0.14 * beat) + exc * 0.22) * uniCalm * rsbSkyDim) + amberRim) * max(seen, introShine) * haloClear * clearMask;

    // Subtle distant violet micro-sparks, hushed during RSB chiaroscuro.
    let fire = step(0.9988, fract(c.a.w * 7919.0 + depth * 13.0)) * smoothstep(0.44, 0.70, d);
    if (fire > 0.5) {
      let ph = t * (0.50 + 0.58 * depth) + c.a.w * 40.0;
      let pulse = pow(0.5 + 0.5 * sin(ph), 2.5);
      px = px + vec2f(sin(t * 0.38 + c.a.w * 90.0), cos(t * 0.30 + depth * 50.0)) * 24.0 * dpr * calm;
      size = (1.05 + 0.82 * pulse) * dpr;
      let warm: vec3f = mix(vec3f(0.72, 0.40, 0.94), vec3f(0.36, 0.84, 0.92), step(0.66, depth));
      col = warm * (0.03 + 0.11 * pulse) * seen * clearMask * rsbSkyDim;
    }
  }
  let q = quad(vi);
  var o: VO;
  o.pos = vec4f(toNdc(px) + q * size * 2.0 / U.v[0].xy, 0.0, 1.0);
  o.q = q;
  o.col = col * U.v[6].z;
  return o;
}
@fragment fn fs(i: VO) -> @location(0) vec4f {
  let r2 = dot(i.q, i.q);
  if (r2 > 1.0) { discard; }
  return vec4f(i.col * exp(-r2 * 1.55), 0.0);
}
`;

/** One light per memory: a crisp jewel-colored 3D faceted crystal star-gem at rest; swollen, a warm Fresnel crystal orb. */
export const ORBS = COMMON + QUAD + /* wgsl */ `
struct Orb { a: vec4f, b: vec4f, c: vec4f }
@group(0) @binding(1) var<storage, read> orbs: array<Orb>;
struct VO { @builtin(position) pos: vec4f, @location(0) q: vec2f, @location(1) @interpolate(flat) i: u32 }
const EXTENT: f32 = 3.6;
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO {
  let o = orbs[ii];
  var v: VO;
  v.i = ii;
  if (f32(ii) >= U.v[7].w || o.a.w <= 0.002) { v.pos = vec4f(9.0, 9.0, 0.0, 1.0); v.q = vec2f(0.0); return v; }
  let q = quad(vi);
  v.pos = vec4f(toNdc(o.a.xy) + q * o.a.z * EXTENT * 2.0 / U.v[0].xy, 0.0, 1.0);
  v.q = q * EXTENT;
  return v;
}
@fragment fn fs(i: VO) -> @location(0) vec4f {
  let o = orbs[i.i];
  let r = length(i.q);
  let tm = U.v[1].x + dot(o.b.rgb, vec3f(17.3, 31.7, 47.1));
  // Warm champagne-amber (#e8b86d) that stays rich and golden without clipping to white.
  let gold: vec3f = vec3f(0.76, 0.56, 0.30);
  let teal: vec3f = vec3f(0.22, 0.94, 0.82);
  let sw = o.c.y;
  var base: vec3f = mix(o.b.rgb, gold, max(sw, 0.88 * o.c.x));
  base = mix(base, teal, o.c.w);
  let spikeH = exp(-abs(i.q.y) * 9.5) * exp(-abs(i.q.x) * 0.92);
  let spikeV = exp(-abs(i.q.x) * 9.5) * exp(-abs(i.q.y) * 1.04);
  let d1 = abs(i.q.x + i.q.y) * 0.7071;
  let d2 = abs(i.q.x - i.q.y) * 0.7071;
  let spikeDiag = (exp(-d1 * 15.0) * exp(-d2 * 1.65) + exp(-d2 * 15.0) * exp(-d1 * 1.65)) * 0.38;
  let rayTone: vec3f = mix(base, vec3f(0.98, 0.90, 0.82), 0.26);
  let glint = (spikeH * 0.82 + spikeV * 0.72 + spikeDiag) * (0.54 + 0.48 * max(o.c.z, o.c.x)) * (0.68 + 0.38 * o.b.w);
  let gemR = r / 0.62;
  var gemBody: vec3f = vec3f(0.0);
  if (gemR < 1.0) {
    let nz = sqrt(max(0.0, 1.0 - gemR * gemR));
    let nrm: vec3f = vec3f(i.q.x / 0.62, i.q.y / 0.62, nz);
    let lightDir: vec3f = normalize(vec3f(cos(tm * 1.1) * 0.55 - 0.32, sin(tm * 0.85) * 0.45 + 0.48, 0.74));
    let diff = max(dot(nrm, lightDir), 0.0);
    let spec = pow(max(dot(reflect(-lightDir, nrm), vec3f(0.0, 0.0, 1.0)), 0.0), 42.0);
    let fres = pow(max(0.0, 1.0 - nz), 2.2);
    let facet = 0.5 + 0.5 * sin(i.q.x * 13.0 - tm * 2.6) * cos(i.q.y * 13.0 + tm * 2.1);
    let edgeCrisp = 1.0 - smoothstep(0.84, 1.0, gemR);
    let deepJewel: vec3f = base * (0.18 + 0.46 * diff + 0.22 * facet);
    let gemRim: vec3f = mix(base, vec3f(0.96, 0.88, 0.78), 0.32) * fres * (0.78 + 0.24 * facet);
    gemBody = (deepJewel + gemRim + vec3f(0.98, 0.92, 0.84) * spec * 0.68) * edgeCrisp;
  }
  let pinpointSpark: vec3f = mix(base, vec3f(0.98, 0.92, 0.82), 0.58) * exp(-r * r * 52.0) * 0.55;
  let star: vec3f = gemBody + rayTone * glint + pinpointSpark;
  // Swollen on stage: warm champagne-amber Fresnel crystal lantern orb.
  var orb: vec3f = base * (spikeH * 0.26 * sw);
  if (r < 1.0 && sw > 0.001) {
    let n: vec3f = vec3f(i.q.x, i.q.y, sqrt(max(0.0, 1.0 - r * r)));
    let l: vec3f = normalize(vec3f(-0.45, 0.55, 0.75));
    let diff = max(dot(n, l), 0.0);
    let spec = pow(max(dot(reflect(-l, n), vec3f(0.0, 0.0, 1.0)), 0.0), 28.0);
    let fres = pow(max(0.0, 1.0 - n.z), 3.0);
    let caustic = 0.5 + 0.5 * sin(i.q.x * 7.0 + i.q.y * 5.0 + U.v[1].x * 2.0);
    let rimCol: vec3f = mix(base, vec3f(0.96, 0.84, 0.60), 0.46) * fres * (0.48 + 0.20 * caustic);
    orb = orb + (base * (0.16 + 0.40 * diff) + rimCol + vec3f(0.98, 0.92, 0.80) * spec * 0.42) * (1.0 - smoothstep(0.88, 1.0, r));
  }
  let col: vec3f = mix(star, orb, smoothstep(0.0, 0.35, sw));
  return vec4f(col * o.a.w * U.v[6].z, 0.0);
}
`;

/** Multiplies the persistent HDR target down each frame: moving light leaves soft trails. */
export const FADE = FULLSCREEN + /* wgsl */ `
@fragment fn fs(i: FO) -> @location(0) vec4f { return vec4f(0.0); }
`;

/** 13-tap bloom downsample with soft-knee luminance prefilter (threshold = 0.85, knee = 0.35) gated on primary mip size so background dust/nebula never bloom into a glare sheet. */
export const BLOOM_DOWN = FULLSCREEN + /* wgsl */ `
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var smp: sampler;
fn tap(uv: vec2f) -> vec3f { return textureSampleLevel(src, smp, uv, 0.0).rgb; }
fn softPrefilter(c: vec3f) -> vec3f {
  let br = max(c.r, max(c.g, c.b));
  let threshold = 0.85;
  let knee = 0.35;
  let soft = clamp(br - threshold + knee, 0.0, 2.0 * knee);
  let contrib = (soft * soft) / (4.0 * knee + 0.0001);
  let w = max(contrib, br - threshold) / max(br, 0.0001);
  return c * clamp(w, 0.0, 1.0);
}
@fragment fn fs(i: FO) -> @location(0) vec4f {
  let dims: vec2f = vec2f(textureDimensions(src));
  let ts: vec2f = 1.0 / dims;
  let uv = i.uv;
  let a = tap(uv + ts * vec2f(-2.0, -2.0)); let b = tap(uv + ts * vec2f(0.0, -2.0)); let c = tap(uv + ts * vec2f(2.0, -2.0));
  let d = tap(uv + ts * vec2f(-2.0, 0.0));  let e = tap(uv);                          let f = tap(uv + ts * vec2f(2.0, 0.0));
  let g = tap(uv + ts * vec2f(-2.0, 2.0));  let h = tap(uv + ts * vec2f(0.0, 2.0));  let k = tap(uv + ts * vec2f(2.0, 2.0));
  let l = tap(uv + ts * vec2f(-1.0, -1.0)); let m = tap(uv + ts * vec2f(1.0, -1.0));
  let n = tap(uv + ts * vec2f(-1.0, 1.0));  let o = tap(uv + ts * vec2f(1.0, 1.0));
  let raw: vec3f = e * 0.125 + (a + c + g + k) * 0.03125 + (b + d + f + h) * 0.0625 + (l + m + n + o) * 0.125;
  let pre: vec3f = softPrefilter(raw);
  let mipGate = smoothstep(480.0, 820.0, max(dims.x, dims.y));
  let col: vec3f = mix(raw, pre, mipGate);
  return vec4f(col, 1.0);
}
`;

/** 9-tap tent upsample, added onto the next larger mip. */
export const BLOOM_UP = FULLSCREEN + /* wgsl */ `
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var smp: sampler;
fn tap(uv: vec2f) -> vec3f { return textureSampleLevel(src, smp, uv, 0.0).rgb; }
@fragment fn fs(i: FO) -> @location(0) vec4f {
  let ts = 1.0 / vec2f(textureDimensions(src));
  let uv = i.uv;
  var col = tap(uv) * 4.0;
  col = col + (tap(uv + vec2f(ts.x, 0.0)) + tap(uv - vec2f(ts.x, 0.0)) + tap(uv + vec2f(0.0, ts.y)) + tap(uv - vec2f(0.0, ts.y))) * 2.0;
  col = col + tap(uv + ts) + tap(uv - ts) + tap(uv + vec2f(ts.x, -ts.y)) + tap(uv + vec2f(-ts.x, ts.y));
  return vec4f(col / 16.0, 1.0);
}
`;

/** Final image: serene velvet nebula, Physarum causal mycelium, Relativistic Kerr lensing, Chiaroscuro RSB lantern & breathWave, threads, and glass. */
export const COMPOSITE = COMMON + FULLSCREEN + /* wgsl */ `
@group(0) @binding(1) var hdrT: texture_2d<f32>;
@group(0) @binding(2) var bloomT: texture_2d<f32>;
@group(0) @binding(3) var smp: sampler;
@group(0) @binding(4) var physarumT: texture_2d<f32>;
` + KERR_WGSL_HELPERS + /* wgsl */ `
fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x),
             mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}
fn fbm(p0: vec2f) -> f32 {
  var p = p0;
  var a = 0.5;
  var s = 0.0;
  for (var k = 0; k < 5; k = k + 1) { s = s + a * vnoise(p); p = p * 2.03 + vec2f(1.7, 9.2); a = a * 0.5; }
  return s;
}
// Xor's rotated-sine fluid turbulence (8 octaves on WebGPU; stepped to 4 octaves in webgl.ts for 60fps iPhone WebGL2).
fn turb(p0: vec2f, tm: f32) -> f32 {
  var p = p0;
  var freq = 1.0;
  var acc = 0.0;
  for (var k = 0; k < 8; k = k + 1) {
    let rx = p.x * 0.6 - p.y * 0.8;
    let ry = p.x * 0.8 + p.y * 0.6;
    p = vec2f(rx, ry);
    acc = acc + sin(freq * p.y + tm + f32(k)) / freq;
    freq = freq * 1.42;
  }
  return acc;
}
fn aces(x: vec3f) -> vec3f {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
}
@fragment fn fs(i: FO) -> @location(0) vec4f {
  let uv = i.uv;
  let t = U.v[1].x;
  let res: vec2f = U.v[0].xy;
  let dpr = U.v[0].w;
  let corr: vec2f = vec2f(U.v[0].z, 1.0);
  let heartUv: vec2f = U.v[3].xy / res;
  let unitUv = U.v[3].z / res.y;
  let reduced = U.v[1].w;
  let beat = U.v[5].x;
  let surge = U.v[5].y;
  let heat = U.v[2].w;
  let calmMode = U.v[6].y;
  let rsbScene = U.v[8].y;
  let rsbPulse = U.v[8].z;
  let rsbPhase = U.v[8].w;
  let rsbMode = U.v[21].x;
  let rsbImp = U.v[21].w;
  let rsbAcc: vec3f = U.v[22].xyz;
  let introGold = U.v[23].x;
  let introShine = U.v[23].y;
  let heartPresence = U.v[23].z;
  let rsbDisp = U.v[23].w;
  let focusUv: vec2f = U.v[26].xy;
  let rsbParting = U.v[26].z;
  let rsbBreath = U.v[26].w;
  let breathEnv = sin(clamp(rsbBreath, 0.0, 1.0) * 3.14159265);

  // Universe 0.35x camera parallax offset & zoom for cosmic backdrop.
  let camPanUv: vec2f = U.v[18].zw;
  let camScale = clamp(1.0 + U.v[20].z, 0.5, 2.0);
  let bgUv: vec2f = (uv - vec2f(0.5, 0.5) - camPanUv) / camScale + vec2f(0.5, 0.5);

  // #1 Relativistic Kerr Event Horizon (a = 0.998) geodesic warp + Lense-Thirring drag.
  let bhUv: vec2f = U.v[24].xy;
  let bhRs = U.v[24].z;
  let bhSpin = U.v[24].w;
  let bhMass = U.v[25].x;
  let edrPeak = max(1.0, U.v[25].y);
  let physMix = U.v[25].z;
  let kerrRes: vec4f = kerrWarpUv(uv, bhUv, corr, bhRs, bhSpin, bhMass, reduced);
  let kerrShadow = kerrRes.z;
  let kerrRing = kerrRes.w;
  let kerrGlow: vec3f = kerrPhotonRadiance(uv, bhUv, corr, bhRs, bhSpin, bhMass, kerrRing, t);

  let toHeart: vec2f = uv - heartUv;
  let dh = length(toHeart * corr) / unitUv;
  let toFocus: vec2f = (uv - focusUv) * corr;
  let dFocus = length(toFocus);
  let alertBoost = step(0.5, rsbMode) * step(rsbMode, 1.5);
  let lensPow = exp(-dh * dh * 1.2) * (0.0018 * beat + 0.0045 * surge + 0.008 * rsbScene * breathEnv) * (1.0 - reduced);
  var sampleUv: vec2f = clamp(kerrRes.xy - toHeart * lensPow, vec2f(0.001), vec2f(0.999));

  // Mode 3 — TIMEBRIDGE: subtle fluted glass refraction.
  let isTime = step(2.5, rsbMode) * step(rsbMode, 3.5);
  let wipeR = rsbPhase * 3.0;
  let fluteMask = isTime * rsbScene * smoothstep(wipeR - 0.25, wipeR + 0.25, dh) * (1.0 - smoothstep(0.75, 0.98, rsbPhase)) * (1.0 - reduced);
  let fluteNorm = cos(uv.x * 54.0 + t * 0.55);
  sampleUv = clamp(sampleUv + vec2f(fluteNorm * 0.0045, sin(uv.y * 28.0) * 0.0012) * fluteMask, vec2f(0.001), vec2f(0.999));

  // Soft breathWave sweeping outward from U.v[26].xy across 1.65..3.45s (zero harsh shockCol/anamorphic flashbangs).
  let breathR = 0.05 + rsbBreath * 0.58;
  let breathBand = exp(-pow((dFocus - breathR) / 0.078, 2.0)) * breathEnv * rsbScene * (1.0 - reduced);

  let caMag = ((0.0008 + 0.0014 * rsbDisp) * breathBand) * (1.0 - reduced);
  let caDir: vec2f = normalize(toFocus + vec2f(0.0001, 0.0001));
  let uvR: vec2f = clamp(sampleUv + caDir * caMag * 1.25, vec2f(0.001), vec2f(0.999));
  let uvY: vec2f = clamp(sampleUv + caDir * caMag * 0.50, vec2f(0.001), vec2f(0.999));
  let uvC: vec2f = clamp(sampleUv - caDir * caMag * 0.50, vec2f(0.001), vec2f(0.999));
  let uvB: vec2f = clamp(sampleUv - caDir * caMag * 1.25, vec2f(0.001), vec2f(0.999));

  let hdr: vec3f = textureSampleLevel(hdrT, smp, sampleUv, 0.0).rgb;
  let physUv: vec2f = clamp(bgUv - toHeart * lensPow, vec2f(0.001), vec2f(0.999));
  // Hush Physarum by 50% during RSB so causal veins never compete with the single recalled memory.
  let phys: vec3f = textureSampleLevel(physarumT, smp, physUv, 0.0).rgb * physMix * (0.22 + 0.08 * heat) * (1.0 - 0.50 * rsbScene);
  let bC: vec3f = textureSampleLevel(bloomT, smp, sampleUv, 0.0).rgb;
  let bR: vec3f = textureSampleLevel(bloomT, smp, uvR, 0.0).rgb;
  let bY: vec3f = textureSampleLevel(bloomT, smp, uvY, 0.0).rgb;
  let bCy: vec3f = textureSampleLevel(bloomT, smp, uvC, 0.0).rgb;
  let bB: vec3f = textureSampleLevel(bloomT, smp, uvB, 0.0).rgb;
  let bloom: vec3f = vec3f(bR.r * 0.62 + bY.r * 0.38, bY.g * 0.30 + bC.g * 0.40 + bCy.g * 0.30, bCy.b * 0.38 + bB.b * 0.62);

  // Serene velvet amethyst & midnight-indigo nebula (~30% calmer baseline), parallax-synced in Universe.
  let warp: vec2f = vec2f(fbm(bgUv * 2.2 + t * 0.034), fbm(bgUv * 2.2 - t * 0.028 + 4.0));
  let n = fbm(bgUv * 3.1 + warp * 1.75 + vec2f(t * 0.020, 0.0));
  let n2 = fbm(bgUv * 4.4 - warp * 1.25 + vec2f(-t * 0.022, 7.0));
  let silkFlow = turb(vec2f(bgUv.x * 2.8, bgUv.y * 1.45) + warp * 0.65, t * 0.50 * (1.0 - reduced));
  let silkBand = pow(exp(-abs(silkFlow) * 2.45), 1.28) * (0.35 + 0.65 * n);
  let glow = exp(-dh * dh * 0.34) * heartPresence;
  let uniDim = 1.0 - heartPresence;
  var neb: vec3f = mix(vec3f(0.0035, 0.0010, 0.0125), mix(vec3f(0.062, 0.010, 0.136), vec3f(0.026, 0.025, 0.098), uniDim), pow(max(n, 0.0), 2.15)) * (0.62 + 0.68 * glow + 0.32 * uniDim) * (1.0 + 0.07 * heat);
  neb = neb + mix(vec3f(0.048, 0.0085, 0.108), vec3f(0.018, 0.056, 0.102), uniDim) * pow(max(n2, 0.0), 2.55) * (0.82 + 0.32 * uniDim);
  neb = neb + vec3f(0.064, 0.011, 0.142) * silkBand * (0.68 + 0.25 * uniDim);
  neb = neb + vec3f(0.052, 0.0085, 0.048) * pow(max(n * n2, 0.0), 1.85) * glow * (0.62 + 0.10 * beat);
  neb = neb + vec3f(0.062, 0.042, 0.018) * (0.30 + 0.54 * n) * introShine * exp(-dh * dh * 0.16);

  // Chiaroscuro RSB: darken nebula by -46% into velvet twilight and place ONE soft candlelit amber lantern behind U.v[26].xy.
  let lantern = exp(-dFocus * dFocus / (0.036 + 0.022 * rsbParting)) * rsbScene * (0.45 + 0.55 * rsbParting) * (1.0 + 0.16 * breathEnv);
  let lanternCol: vec3f = mix(vec3f(0.68, 0.44, 0.18), rsbAcc, 0.20);
  neb = neb * (1.0 - 0.46 * rsbScene) + lanternCol * (0.048 + 0.018 * n) * lantern;

  // Delicate whisper-level mode accents tightly localized near the lantern so the dark twilight sky stays serene.
  var modeFx: vec3f = vec3f(0.0);
  if (rsbScene > 0.005 && reduced < 0.5) {
    let ang = atan2(toFocus.y, toFocus.x);
    let localEnv = exp(-dFocus * 3.4) * rsbParting;
    if (rsbMode < 0.5) {
      let cur = turb(vec2f(uv.x * 3.2, uv.y * 0.72), t * 0.65);
      let ribbon = exp(-abs(cur) * 2.4) * localEnv;
      modeFx = vec3f(0.72, 0.36, 0.48) * ribbon * 0.036 * rsbScene;
    } else if (rsbMode < 1.5) {
      let ringLock = exp(-abs(dFocus - (0.14 + 0.02 * rsbPulse)) * 34.0);
      modeFx = vec3f(0.76, 0.34, 0.22) * ringLock * 0.042 * rsbScene * rsbParting;
    } else if (rsbMode < 2.5) {
      let rays = pow(max(0.0, 0.5 + 0.5 * sin(ang * 8.0 + t * 0.5 + n * 2.0)), 5.0) * localEnv;
      modeFx = vec3f(0.72, 0.46, 0.20) * rays * 0.036 * rsbScene;
    } else if (rsbMode < 3.5) {
      let c1 = turb(uv * 3.8 + vec2f(t * 0.10, -t * 0.07), t * 0.38);
      let caust = pow(max(0.0, 1.0 - abs(c1) * 1.6), 3.0) * localEnv;
      modeFx = vec3f(0.72, 0.50, 0.24) * caust * 0.032 * rsbScene;
    } else {
      let spoke = pow(max(0.0, cos(ang * 7.0 - t * 0.3)), 26.0) * localEnv;
      modeFx = vec3f(0.72, 0.48, 0.22) * spoke * 0.034 * rsbScene;
    }
  }

  // Soft velvet Heart aura (0.032 resting) + gentle candlelit breathWave (zero harsh HDR glow).
  let heartOff: vec2f = (uv - heartUv - U.v[7].xy) * corr;
  let da = length(heartOff) / (unitUv * 0.78);
  let aura = exp(-da * da * 0.88) * (0.032 + 0.008 * beat + 0.020 * surge * (1.0 - 0.6 * reduced) + 0.028 * introGold + 0.018 * (0.60 + 0.40 * breathEnv) * rsbScene) * (1.0 + 0.08 * heat) * heartPresence * (1.0 - 0.28 * rsbParting);
  let auraTone: vec3f = mix(vec3f(0.86, 0.24, 0.60), mix(vec3f(0.70, 0.46, 0.18), rsbAcc, 0.20 * rsbScene), max(introGold, max(U.v[7].z * min(surge * 3.0, 1.0), rsbScene)));
  let breathWave: vec3f = mix(vec3f(0.68, 0.44, 0.18), rsbAcc, 0.20) * breathBand * (0.030 + 0.014 * rsbImp);
  var col: vec3f = (neb + phys + modeFx + hdr * (1.0 + U.v[1].z * 0.04) + bloom * (0.22 + 0.03 * rsbScene)) * kerrShadow
          + kerrGlow + auraTone * aura + breathWave;

  // Shooting stars carry real events: gentle silk-gold, violet, or teal filaments with calm luminosity.
  for (var k = 0u; k < 4u; k = k + 1u) {
    let ab = U.v[9u + k * 2u];
    let hd = U.v[10u + k * 2u];
    if (hd.y > 0.001) {
      let pa = (uv - ab.xy) * corr;
      let ba = (ab.zw - ab.xy) * corr;
      let s = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-8), 0.0, 1.0);
      let dist = length(pa - ba * s) * res.y / dpr;
      let head = hd.x;
      let behind = head - s;
      let f = clamp(1.0 - behind / 0.28, 0.0, 1.0) * step(0.0, behind);
      let w = 0.50 + 1.45 * f;
      let streak = exp(-dist * dist / (w * w)) * f * f * 0.84 + exp(-dist * dist / (10.0 * w * w)) * f * f * 0.14;
      let hp = (ab.xy + (ab.zw - ab.xy) * min(head, 1.0) - uv) * corr;
      let db = length(hp) * res.y / dpr;
      let star = (exp(-db * db / 9.0) * 1.35 + exp(-db * db / 90.0) * 0.22) * step(head, 1.0);
      col = col + tone(hd.z) * (streak + star) * hd.y;
    }
  }

  // Two quiet shooting stars cross the open sky at rest.
  for (var k = 0u; k < 2u; k = k + 1u) {
    let ab = U.v[17u + k * 2u];
    let hd = U.v[18u + k * 2u];
    if (hd.y > 0.001) {
      let pa = (uv - ab.xy) * corr;
      let ba = (ab.zw - ab.xy) * corr;
      let s = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-8), 0.0, 1.0);
      let dist = length(pa - ba * s) * res.y / dpr;
      let behind = hd.x - s;
      let f = clamp(1.0 - behind / 0.45, 0.0, 1.0) * step(0.0, behind);
      let w = 0.35 + 0.85 * f;
      let streak = exp(-dist * dist / (w * w)) * f * f * 0.72 + exp(-dist * dist / (12.0 * w * w)) * f * f * 0.11;
      let hp = (ab.xy + (ab.zw - ab.xy) * min(hd.x, 1.0) - uv) * corr;
      let db = length(hp) * res.y / dpr;
      let star = (exp(-db * db / 6.0) * 1.25 + exp(-db * db / 60.0) * 0.16) * step(hd.x, 1.0);
      col = col + vec3f(0.84, 0.78, 0.96) * (streak + star) * hd.y * (1.0 - 0.65 * rsbScene);
    }
  }

  // Gentle extra calm-mode hush at rest while keeping the recalled RSB spotlight luminous.
  col = col * mix(1.0 - 0.14 * calmMode, 1.0, rsbScene * 0.65);

  // Filmic ACES blended with gentle tanh saturation roll-off, plus post-gamma EDR headroom capped at 0.06 during RSB.
  let edrScale = mix(0.20, 0.06, rsbScene);
  let edrCap = mix(0.22, 0.06, rsbScene);
  let edrHeadroom: vec3f = min(max(col - vec3f(0.95), vec3f(0.0)) * max(0.0, edrPeak - 1.0) * edrScale, vec3f(edrCap));
  let softHdr: vec3f = tanh(col * 0.62);
  col = mix(aces(col), softHdr, 0.22);

  // Subtle anamorphic edge vignette + organic 35mm micro-grain.
  let edgeDist = length((uv - vec2f(0.5, 0.5)) * vec2f(1.15, 1.0));
  let filmVig = 1.0 - (0.18 + 0.14 * rsbScene + 0.08 * alertBoost * rsbScene) * pow(clamp(edgeDist * 1.12, 0.0, 1.3), 2.4);
  col = col * filmVig * (1.0 - 0.16 * pow(clamp(dh / 3.4, 0.0, 1.3), 2.2)) * (1.0 - 0.12 * U.v[3].w);
  col = col + (hash21(uv * res + fract(t) * 97.0) - 0.5) * 0.012;
  var out: vec3f = pow(max(col, vec3f(0.0)), vec3f(1.0 / 2.2)) + edrHeadroom;

  // Words float on glass: the bloom chain is already a blur of the field.
  let px = U.v[6].x;
  let gt = U.v[8].x;
  if (U.v[6].w > 0.5) {
    out = out * mix(1.0, 0.68 + 0.32 * rsbScene, smoothstep(0.27, 0.41, uv.y));
  } else if (px > 0.0 || gt > 0.0) {
    let frost: vec3f = pow(aces(bloom * 0.72 + hdr * 0.18 + neb), vec3f(1.0 / 2.2));
    let g: vec3f = min(mix(out, frost, 0.42) * (0.68 + 0.10 * heat) + vec3f(0.022, 0.008, 0.044), vec3f(0.22, 0.14, 0.30));
    var m = 0.0;
    if (px > 0.0) { m = smoothstep(px - 0.0012, px + 0.0012, uv.x); }
    if (gt > 0.0) { m = max(m, smoothstep(gt - 0.03, gt + 0.03, uv.y)); }
    out = mix(out, g, m);
    if (px > 0.0) {
      let sx = (uv.x - px) * res.x / dpr;
      let pulse = 0.78 + 0.22 * sin(uv.y * 28.0 - t * 4.0) * heat;
      out = out + vec3f(0.82, 0.56, 0.96) * exp(-sx * sx / 2.6) * (0.042 + 0.12 * heat) * pulse;
    }
  }
  return vec4f(out, 1.0);
}
`;
