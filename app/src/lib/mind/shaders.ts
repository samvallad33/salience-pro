// The Engram Field, in WGSL (and transpiled cleanly to GLSL ES 300 by webgl.ts for iOS Safari).
// The heart beats and glows at the centre of the open area; when RSB fires, it takes center stage
// for a 5-second semantic ignition scene across 5 distinct visual archetypes (Embrace, Alert,
// Eureka, Timebridge, Constellation).
//
// Uniform lanes (U.v[n]); every position is in device pixels unless it says uv:
//  0 res.x res.y aspect dpr                   1 time dt breath reduced
//  2 cursor.xy cursorOn heat                  3 heart.xy unit idle
//  4 - - - wake                               5 beat surge - thinking
//  6 panelX(uv) glass gain narrow             7 lean.xy(uv) surgeGold orbCount
//  8 glassTop(uv) rsbScene rsbPulse rsbPhase  9-16 four threads: (a.uv b.uv) (head alpha colour -)
// 17-20 two quiet shooting stars at rest      21 rsbMode rsbShockAge rsbFreeze rsbImportance
// 22 rsbAccent.rgb rsbEnergy                  23 rsbFocusX rsbFocusY rsbWaveMix rsbDispersion
// 24 kerrXUv kerrYUv kerrRadiusUv kerrSpin    25 kerrMass edrPeak physarumMix counterfactualDim
// Cell: a = x y z rnd; c.w = 0 dust (screen uv), 1 heart (local units), 2 halo dust (local units)
// Orb:  a = x y radius alpha, b = rgb glow, c = gold swell focus teal
import { KERR_WGSL_HELPERS } from './kerr-composite';

const COMMON = /* wgsl */ `
struct Uni { v: array<vec4f, 26> }
@group(0) @binding(0) var<uniform> U: Uni;

fn toNdc(px: vec2f) -> vec2f { return vec2f(px.x / U.v[0].x * 2.0 - 1.0, 1.0 - px.y / U.v[0].y * 2.0); }
fn hash21(p: vec2f) -> f32 {
  var p3 = fract(vec3f(p.xyx) * 0.1031);
  p3 = p3 + dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
// 0 violet (your words), 1 gold (the past came back), 2 teal (another AI)
fn tone(k: f32) -> vec3f {
  if (k > 1.5) { return vec3f(0.30, 0.95, 0.82); }
  if (k > 0.5) { return vec3f(1.0, 0.80, 0.46); }
  return vec3f(0.74, 0.58, 1.0);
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
  let heart = U.v[3].xy;
  let unit = U.v[3].z;
  let wake = U.v[4].w;
  let beat = U.v[5].x;
  let surge = U.v[5].y;
  let rsbScene = U.v[8].y;
  let rsbPulse = U.v[8].z;
  let rsbPhase = U.v[8].w;
  let rsbMode = U.v[21].x;
  let rsbShock = U.v[21].y;
  let rsbFreeze = U.v[21].z;
  let rsbImp = U.v[21].w;
  let rsbAcc: vec3f = U.v[22].xyz;
  let introGold = U.v[23].x;
  let introShine = U.v[23].y;
  let heartPresence = U.v[23].z;
  let motionDamp = 1.0 - 0.90 * rsbFreeze;
  let shockKick = step(0.0, rsbShock) * exp(-max(0.0, rsbShock) * 3.8);
  var px: vec2f;
  var size: f32;
  var col: vec3f;
  if (c.c.w > 0.5 && c.c.w < 1.5) {
    // Pillowy rose-orchid volumetric Heart: rich saturated color (never grey!), soft dreamy cloud edges, and a subtle poised heartbeat.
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

    // 1. Living 3D volumetric sway + fluid silk currents so the Heart is always organically alive, never static.
    let swayAng = sin(t * 0.68) * 0.13 * calm * motionDamp;
    lp = vec2f(lp.x * cos(swayAng) + domeZ * sin(swayAng) * 0.028, lp.y) + lean * (0.28 + 0.48 * domeZ) * 0.40;

    let flowSpd = (1.10 + 1.35 * thinkLvl + 2.2 * rsbScene) * motionDamp;
    let flow = sin(lp.y * 8.2 + t * 0.92 * flowSpd + c.a.w * 6.28);
    let flow2 = cos(lp.x * 7.4 - t * 0.78 * flowSpd + c.a.w * 4.0);
    let vortexTang: vec2f = normalize(vec2f(-lp.y, lp.x) + vec2f(0.0001, 0.0001)) * side;
    let vortexAmt = sin(arcU * 14.0 - t * 3.6 * side + c.a.w * 6.28) * (0.0022 + 0.0045 * thinkLvl) * smoothstep(0.35, 0.90, shellF) * calm;
    lp = lp + vec2f(flow, flow2) * (0.0042 + 0.0020 * surge + 0.009 * rsbScene * motionDamp) * calm + vortexTang * vortexAmt;

    // 2. Subtle, poised heartbeat: gentle 0.8% breath & warm inner glow glide (never excessive pumping!).
    let normPh = clamp(beatPh / period, 0.0, 1.0);
    let lubD = (normPh - (0.05 + arcU * 0.10)) / 0.095;
    let dubD = (normPh - (0.25 + shellF * 0.07)) / 0.090;
    let lubWave = step(0.0, beatPh) * exp(-lubD * lubD);
    let dubWave = step(0.0, beatPh) * 0.68 * exp(-dubD * dubD);
    let lanternD = (shellF - (0.05 + normPh * 1.85)) / 0.36;
    let innerLantern = step(0.0, beatPh) * exp(-lanternD * lanternD) * exp(-normPh * 2.4);
    let sysPulse = lubWave * 0.0085 + dubWave * 0.0055;

    // 3. Keystroke listening warmth + interactive tap ripple.
    let keyEnv = step(0.0, keyAge) * exp(-max(0.0, keyAge) * 3.2);
    let synWave = pow(0.5 + 0.5 * sin(arcU * 12.0 + t * 7.5 + c.a.w * 6.28), 2.0);
    let keySpark = keyEnv * synWave * (0.35 + 0.65 * (1.0 - min(1.0, shellF)));
    let tapOn = step(0.0, tapAge);
    let tapD = (shellF - max(0.0, tapAge) * 1.55) * 4.0;
    let tapKick = tapOn * exp(-max(0.0, tapAge) * 2.1) * (0.28 + 0.62 * exp(-tapD * tapD));

    let uniDissolve = 1.0 - heartPresence;
    let scalePulse = (1.0 + sysPulse + 0.022 * surge + 0.026 * tapKick - 0.035 * rsbFreeze + 0.042 * rsbScene + 0.024 * rsbPulse + 0.04 * shockKick + 0.025 * introGold) * (1.0 + uniDissolve * 2.35);
    px = heart + vec2f(lp.x, -lp.y) * unit * scalePulse;
    // Plush overlapping velvet sprites so the Heart fuses into a seamless glowing rose-orchid cloud (zero gritty dots or sharp outline!).
    size = (3.05 + 0.10 * innerLantern + 0.08 * lubWave + 0.18 * keySpark + 0.24 * tapKick + 0.26 * surge + 0.20 * rsbScene + 0.16 * introGold) * dpr;

    // 4. Deep saturated rose-magenta & ruby-orchid (low green so it NEVER looks grey!) + full body with buttery outer feathering.
    let core = 1.0 - smoothstep(0.0, 0.88, shellF);
    let seamFix = 0.52 + 0.48 * smoothstep(0.0, 0.046, abs(c.a.x));
    let softEdge = pow(max(0.0, 1.0 - smoothstep(0.64, 1.14, shellF)), 1.45);
    let feather = (0.08 + 0.92 * softEdge) * (0.68 + 0.32 * domeZ) * seamFix;
    let vortexGlow = pow(0.5 + 0.5 * sin(arcU * 16.0 - t * 4.4 * side + c.a.w * 3.14), 3.0) * smoothstep(0.45, 0.88, shellF) * thinkLvl;
    let roseBase: vec3f = mix(vec3f(0.92, 0.09, 0.52), vec3f(1.0, 0.28, 0.68), 0.20 + 0.72 * core);
    let goldHeart: vec3f = mix(vec3f(1.0, 0.72, 0.30), vec3f(1.0, 0.90, 0.64), 0.34 + 0.58 * core);
    let baseHeart: vec3f = mix(roseBase, goldHeart, clamp(introGold, 0.0, 1.0));
    let beatGlowCol: vec3f = mix(vec3f(1.0, 0.32, 0.70), vec3f(1.0, 0.86, 0.52), max(0.22, introGold));
    let beatLantern: vec3f = beatGlowCol * (0.015 * innerLantern + 0.012 * lubWave + 0.008 * dubWave);
    let synCol: vec3f = mix(vec3f(0.96, 0.42, 0.84), vec3f(1.0, 0.84, 0.54), 0.50) * keySpark * 0.08;
    let thinkCol: vec3f = mix(vec3f(1.0, 0.82, 0.48), vec3f(0.46, 0.94, 0.88), 0.40) * vortexGlow * 0.12;
    let tapCol: vec3f = vec3f(1.0, 0.84, 0.56) * tapKick * 0.14;
    let goldVein: vec3f = vec3f(1.0, 0.82, 0.48) * surge * U.v[7].z * (0.14 + 0.12 * core);
    let modeTint: vec3f = mix(vec3f(1.0, 0.80, 0.44), rsbAcc, 0.24);
    let goldSuper: vec3f = mix(modeTint, vec3f(1.0, 0.90, 0.68), core * 0.55) * rsbScene * (0.11 + 0.10 * rsbPulse + 0.13 * shockKick) * (0.72 + 0.28 * rsbImp);
    col = (baseHeart * (0.118 + 0.062 * surge + 0.055 * introGold) + beatLantern + synCol + thinkCol + tapCol + goldVein + goldSuper) * feather;
    col = col * smoothstep(0.0, 0.16, wake) * (1.0 + 0.18 * heat) * heartPresence * heartPresence;
  } else {
    var d: f32;
    let depth = c.a.z;
    if (c.c.w > 1.5) {
      // Halo accretion field: lively violet-stardust spiral at rest, transforming into 5 archetype regimes during RSB!
      let r = length(c.a.xy);
      let baseA = atan2(c.a.y, c.a.x) + t * (0.115 + 0.04 * surge) / (0.36 + r) * (1.0 - U.v[1].w);
      var targetPx: vec2f = heart + vec2f(cos(baseA), -sin(baseA)) * r * unit * (1.0 + 0.006 * beat);
      if (rsbScene > 0.005) {
        var rsbPx: vec2f = targetPx;
        if (rsbMode < 0.5) {
          // Mode 0 — EMBRACE: twin lag-behind Rodrigues helices spiraling into rising rose-gold ember plumes.
          let side = step(0.5, depth) * 2.0 - 1.0;
          let lagA = atan2(c.a.y, c.a.x) + (t * 0.95 * motionDamp - r * 3.4) * side;
          let embraceR = r * (0.82 + 0.34 * step(0.0, rsbShock) + 0.18 * sin(t * 2.1 + c.a.w * 6.28)) * (1.0 - 0.25 * rsbFreeze);
          let riseY = step(0.0, rsbShock) * max(0.0, rsbShock) * (0.28 + 0.45 * c.a.w) * unit;
          rsbPx = heart + vec2f(cos(lagA) * 1.15, -sin(lagA) * 0.78) * embraceR * unit + vec2f(side * 0.08 * unit * (1.0 - rsbPhase), -riseY);
        } else if (rsbMode < 1.5) {
          // Mode 1 — ALERT: snaps into a poised crimson-gold guardian ring without frantic flare.
          let torusR = mix(r, 0.50 + 0.07 * sin(c.a.w * 29.0) + 0.18 * shockKick, 0.72 + 0.22 * rsbFreeze);
          let alertA = atan2(c.a.y, c.a.x) + t * (1.15 * motionDamp) / (0.34 + torusR);
          rsbPx = heart + vec2f(cos(alertA), -sin(alertA) * 0.88) * torusR * unit;
        } else if (rsbMode < 2.5) {
          // Mode 2 — EUREKA: Thomas Strange Attractor swirl -> gentle crystal expansion -> calm radiance.
          let tx0 = c.a.x + sin(c.a.y * 5.2 + t * 1.2 * motionDamp) * 0.22 - 0.15 * c.a.x;
          let ty0 = c.a.y + sin(c.a.x * 5.2 - t * 1.1 * motionDamp) * 0.22 - 0.15 * c.a.y;
          let burstScale = (1.0 - 0.18 * rsbFreeze) + 0.42 * shockKick + 0.16 * step(0.0, rsbShock) * max(0.0, rsbShock);
          rsbPx = heart + vec2f(tx0, -ty0) * burstScale * unit * 1.08;
        } else if (rsbMode < 3.5) {
          // Mode 3 — TIMEBRIDGE: serene golden-ratio Fibonacci bokeh depth planes drifting gently upward through warm light.
          let fibA = atan2(c.a.y, c.a.x) + t * 0.18 * motionDamp + depth * 2.39996;
          let fibR = r * (1.08 + 0.28 * depth);
          let driftY = sin(t * 0.9 + c.a.w * 25.0) * 0.14 * unit;
          rsbPx = heart + vec2f(cos(fibA) * 1.35, -sin(fibA) * 0.92) * fibR * unit + vec2f(0.0, -driftY);
        } else {
          // Mode 4 — CONSTELLATION: 7 golden-ratio star-knots orbiting the centered Heart and locking inward on detonation!
          let knot = floor(c.a.w * 7.0);
          let knotA = knot * 2.399963 + t * 0.32 * motionDamp;
          let knotR = (0.58 + 0.42 * fract(knot * 0.618034)) * (1.0 - 0.18 * rsbFreeze + 0.16 * shockKick);
          let knotCenter: vec2f = vec2f(cos(knotA) * 1.25, -sin(knotA) * 0.92) * knotR;
          let localSpread: vec2f = vec2f(cos(c.a.w * 91.0 + t), sin(c.a.w * 73.0 - t)) * (0.06 + 0.10 * depth);
          rsbPx = heart + (knotCenter + localSpread) * unit;
        }
        px = mix(targetPx, rsbPx, rsbScene);
      } else {
        px = targetPx;
      }
      d = distance(px, heart) / unit;
    } else {
      // Multi-parallax cosmic dust flowing continuously across the purple sky (never static!).
      let calm = 1.0 - U.v[1].w;
      var uv = fract(c.a.xy + vec2f(t * (0.0045 + 0.006 * depth), -t * (0.0025 + 0.003 * depth)) * calm * motionDamp);
      uv = uv + vec2f(sin(t * 0.18 + c.a.w * 40.0), cos(t * 0.15 + c.a.w * 31.0)) * 0.014 * calm * motionDamp;
      uv = uv + (U.v[2].xy / U.v[0].xy - 0.5) * (depth - 0.5) * 0.018 * U.v[2].z;
      px = uv * U.v[0].xy;
      let toC: vec2f = px - heart;
      let radialKick = (-0.09 * rsbFreeze + 0.14 * shockKick) * rsbScene;
      px = px + toC * radialKick;
      d = distance(px, heart) / unit;
    }
    var exc = 0.0;
    let heat = U.v[2].w;
    let tapAgeDust = U.v[4].x;
    let periodDust = max(0.5, U.v[4].y);
    let beatPhDust = U.v[5].z;
    let beatWaveD = (d - (0.30 + clamp(beatPhDust / periodDust, 0.0, 1.0) * 0.95)) * 2.6;
    let haloBeatRipple = step(0.0, beatPhDust) * exp(-beatWaveD * beatWaveD) * exp(-d * 1.45) * 0.042;
    let tapWaveD = (d - (0.24 + max(0.0, tapAgeDust) * 1.65)) * 4.2;
    let tapHaloRing = step(0.0, tapAgeDust) * exp(-max(0.0, tapAgeDust) * 1.8) * exp(-tapWaveD * tapWaveD) * 0.32;
    let spark = step(0.92, hash21(vec2f(c.a.w * 97.0, floor(t * 8.0 + c.a.w * 7.0))));
    exc = exc + heat * (0.05 + 0.65 * spark) + haloBeatRipple + tapHaloRing + surge * 0.09 * exp(-d * d * 0.7) + rsbScene * (0.07 + 0.10 * shockKick) * exp(-d * d * 0.55);
    let tw = 0.35 + 0.65 * sin(t * (1.1 + c.a.w * 2.4) + c.a.w * 60.0);
    let near = exp(-d * d * 0.85);
    let seen = 1.0 - smoothstep(wake * 3.4 - 0.5, wake * 3.4, d);
    size = (0.65 + 1.15 * depth + 0.85 * exc + 0.32 * introShine * tw + (0.24 * near + 0.15 * shockKick) * rsbScene) * dpr;
    let rsbDustCol: vec3f = mix(vec3f(1.0, 0.84, 0.52), rsbAcc, 0.26);
    let tint = mix(mix(vec3f(0.68, 0.42, 1.0), vec3f(0.98, 0.50, 0.88), c.a.w), rsbDustCol, max(0.74 * rsbScene, 0.72 * introShine));
    let goldDust: vec3f = rsbDustCol * (surge * U.v[7].z * near * 0.05 + introShine * tw * (0.08 + 0.14 * depth) + rsbScene * (0.045 + 0.07 * rsbPulse + 0.09 * shockKick) * (0.34 + 0.66 * near));
    let uniBoost = 1.0 + (1.0 - heartPresence) * 0.85;
    let haloClear = mix(1.0, smoothstep(0.18, 0.44, d), step(1.5, c.c.w) * heartPresence);
    col = (tint * ((0.036 * tw * (0.4 + 0.6 * depth) + 0.042 * near * heartPresence * (1.0 + 0.18 * beat) + exc * 0.32) * uniBoost) + goldDust) * max(seen, introShine) * haloClear;
    // Subtle distant violet micro-sparks (never large white dots and never crossing the Heart!).
    let fire = step(0.9986, fract(c.a.w * 7919.0 + depth * 13.0)) * smoothstep(0.42, 0.68, d);
    if (fire > 0.5) {
      let ph = t * (0.55 + 0.65 * depth) + c.a.w * 40.0;
      let pulse = pow(0.5 + 0.5 * sin(ph), 2.5);
      px = px + vec2f(sin(t * 0.42 + c.a.w * 90.0), cos(t * 0.34 + depth * 50.0)) * 28.0 * dpr * (1.0 - U.v[1].w);
      size = (1.15 + 0.95 * pulse) * dpr;
      let warm = mix(vec3f(0.76, 0.42, 1.0), vec3f(0.38, 0.88, 0.96), step(0.66, depth));
      col = warm * (0.04 + 0.16 * pulse) * seen;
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

/** One light per memory: a razor-crisp jewel-colored 3D faceted crystal star-gem at rest; swollen, a large Fresnel crystal orb. */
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
  let gold = vec3f(1.0, 0.80, 0.34);
  let teal = vec3f(0.22, 0.96, 0.84);
  let sw = o.c.y;
  var base = mix(o.b.rgb, gold, max(sw, 0.82 * o.c.x));
  base = mix(base, teal, o.c.w);
  // Crisp, unmistakable 4-point + diagonal celestial starlight spikes tinted in jewel color (zero blurry round fog!).
  let spikeH = exp(-abs(i.q.y) * 9.5) * exp(-abs(i.q.x) * 0.92);
  let spikeV = exp(-abs(i.q.x) * 9.5) * exp(-abs(i.q.y) * 1.04);
  let d1 = abs(i.q.x + i.q.y) * 0.7071;
  let d2 = abs(i.q.x - i.q.y) * 0.7071;
  let spikeDiag = (exp(-d1 * 15.0) * exp(-d2 * 1.65) + exp(-d2 * 15.0) * exp(-d1 * 1.65)) * 0.42;
  let rayTone: vec3f = mix(base, vec3f(1.0, 0.92, 1.0), 0.32);
  let glint = (spikeH * 0.88 + spikeV * 0.76 + spikeDiag) * (0.58 + 0.52 * max(o.c.z, o.c.x)) * (0.72 + 0.42 * o.b.w);
  // Rich colored 3D faceted crystal gem sphere (kept below RGB=1 clip so jewel facets & Fresnel rim stay vividly visible!).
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
    let deepJewel: vec3f = base * (0.18 + 0.48 * diff + 0.24 * facet);
    let gemRim: vec3f = mix(base, vec3f(1.0, 0.88, 1.0), 0.38) * fres * (0.85 + 0.28 * facet);
    gemBody = (deepJewel + gemRim + vec3f(1.0, 0.96, 1.0) * spec * 0.95) * edgeCrisp;
  }
  let pinpointSpark: vec3f = mix(base, vec3f(1.0), 0.72) * exp(-r * r * 52.0) * 0.65;
  let star = gemBody + rayTone * glint + pinpointSpark;
  // Swollen, it expands into a larger luminous Fresnel crystal orb.
  var orb = base * (spikeH * 0.35 * sw);
  if (r < 1.0 && sw > 0.001) {
    let n = vec3f(i.q.x, i.q.y, sqrt(max(0.0, 1.0 - r * r)));
    let l = normalize(vec3f(-0.45, 0.55, 0.75));
    let diff = max(dot(n, l), 0.0);
    let spec = pow(max(dot(reflect(-l, n), vec3f(0.0, 0.0, 1.0)), 0.0), 28.0);
    let fres = pow(max(0.0, 1.0 - n.z), 3.0);
    let caustic = 0.5 + 0.5 * sin(i.q.x * 7.0 + i.q.y * 5.0 + U.v[1].x * 2.4);
    let rimCol: vec3f = mix(base, vec3f(1.0, 0.94, 0.80), 0.55) * fres * (0.52 + 0.22 * caustic);
    orb = orb + (base * (0.14 + 0.42 * diff) + rimCol + vec3f(1.0) * spec * 0.55) * (1.0 - smoothstep(0.88, 1.0, r));
  }
  let col = mix(star, orb, smoothstep(0.0, 0.35, sw));
  return vec4f(col * o.a.w * U.v[6].z, 0.0);
}
`;

/** Multiplies the persistent HDR target down each frame: moving light leaves soft trails. */
export const FADE = FULLSCREEN + /* wgsl */ `
@fragment fn fs(i: FO) -> @location(0) vec4f { return vec4f(0.0); }
`;

/** 13-tap bloom downsample (one mip at a time). */
export const BLOOM_DOWN = FULLSCREEN + /* wgsl */ `
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var smp: sampler;
fn tap(uv: vec2f) -> vec3f { return textureSampleLevel(src, smp, uv, 0.0).rgb; }
@fragment fn fs(i: FO) -> @location(0) vec4f {
  let ts = 1.0 / vec2f(textureDimensions(src));
  let uv = i.uv;
  let a = tap(uv + ts * vec2f(-2.0, -2.0)); let b = tap(uv + ts * vec2f(0.0, -2.0)); let c = tap(uv + ts * vec2f(2.0, -2.0));
  let d = tap(uv + ts * vec2f(-2.0, 0.0));  let e = tap(uv);                          let f = tap(uv + ts * vec2f(2.0, 0.0));
  let g = tap(uv + ts * vec2f(-2.0, 2.0));  let h = tap(uv + ts * vec2f(0.0, 2.0));  let k = tap(uv + ts * vec2f(2.0, 2.0));
  let l = tap(uv + ts * vec2f(-1.0, -1.0)); let m = tap(uv + ts * vec2f(1.0, -1.0));
  let n = tap(uv + ts * vec2f(-1.0, 1.0));  let o = tap(uv + ts * vec2f(1.0, 1.0));
  let col = e * 0.125 + (a + c + g + k) * 0.03125 + (b + d + f + h) * 0.0625 + (l + m + n + o) * 0.125;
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

/** Final image: volumetric nebula, Physarum causal mycelium, Relativistic Kerr lensing (a=0.998), 5 RSB optical regimes, 6-band spectral dispersion, threads, and glass. */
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
  let res = U.v[0].xy;
  let dpr = U.v[0].w;
  let corr = vec2f(U.v[0].z, 1.0);
  let heartUv = U.v[3].xy / res;
  let unitUv = U.v[3].z / res.y;
  let reduced = U.v[1].w;
  let beat = U.v[5].x;
  let surge = U.v[5].y;
  let heat = U.v[2].w;
  let rsbScene = U.v[8].y;
  let rsbPulse = U.v[8].z;
  let rsbPhase = U.v[8].w;
  let rsbMode = U.v[21].x;
  let rsbShock = U.v[21].y;
  let rsbFreeze = U.v[21].z;
  let rsbImp = U.v[21].w;
  let rsbAcc: vec3f = U.v[22].xyz;
  let introGold = U.v[23].x;
  let introShine = U.v[23].y;
  let heartPresence = U.v[23].z;
  let rsbDisp = U.v[23].w;

  // #1 Relativistic Kerr Event Horizon (a = 0.998) geodesic warp + Lense-Thirring drag + RSB Einstein micro-lens.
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
  let alertBoost = step(0.5, rsbMode) * step(rsbMode, 1.5);
  let lensPow = exp(-dh * dh * (1.1 + 0.7 * alertBoost)) * (0.0022 * beat + 0.0065 * surge + (0.015 + 0.014 * alertBoost) * rsbScene * (0.55 + 0.45 * rsbPulse) + 0.024 * rsbFreeze) * (1.0 - reduced);
  var sampleUv: vec2f = clamp(kerrRes.xy - toHeart * lensPow, vec2f(0.001), vec2f(0.999));

  // Mode 3 — TIMEBRIDGE: fluted frosted-glass derivative refraction wiping smoothly outward from the centered Heart!
  let isTime = step(2.5, rsbMode) * step(rsbMode, 3.5);
  let wipeR = rsbPhase * 3.4;
  let fluteMask = isTime * rsbScene * smoothstep(wipeR - 0.25, wipeR + 0.25, dh) * (1.0 - smoothstep(0.75, 0.98, rsbPhase)) * (1.0 - reduced);
  let fluteNorm = cos(uv.x * 54.0 + t * 0.55);
  sampleUv = clamp(sampleUv + vec2f(fluteNorm * 0.0085, sin(uv.y * 28.0) * 0.002) * fluteMask, vec2f(0.001), vec2f(0.999));

  // Expanding shockwave ring driven strictly by shared rsbShockAge clock (0..1 after detonation).
  let shockOn = step(0.0, rsbShock) * (1.0 - smoothstep(0.75, 1.0, rsbShock));
  let shockR = max(0.0, rsbShock) * 3.1;
  let shockBand = exp(-pow((dh - shockR) * 5.2, 2.0)) * shockOn * rsbScene * (1.0 - reduced);

  // Chromatic dispersion stays 0.0 at rest (zero purple/blue edge fringe on the Heart!) and shimmers subtly only during RSB detonation.
  let caMag = ((0.0016 + 0.0032 * rsbDisp) * shockBand + 0.0012 * rsbScene * rsbPulse) * (1.0 - reduced);
  let caDir: vec2f = normalize(toHeart + vec2f(0.0001, 0.0001));
  let uvR: vec2f = clamp(sampleUv + caDir * caMag * 1.35, vec2f(0.001), vec2f(0.999));
  let uvY: vec2f = clamp(sampleUv + caDir * caMag * 0.55, vec2f(0.001), vec2f(0.999));
  let uvC: vec2f = clamp(sampleUv - caDir * caMag * 0.55, vec2f(0.001), vec2f(0.999));
  let uvB: vec2f = clamp(sampleUv - caDir * caMag * 1.35, vec2f(0.001), vec2f(0.999));

  let hdr = textureSampleLevel(hdrT, smp, sampleUv, 0.0).rgb;
  let phys: vec3f = textureSampleLevel(physarumT, smp, sampleUv, 0.0).rgb * physMix * (0.20 + 0.28 * heat + 0.45 * rsbScene);
  let bC: vec3f = textureSampleLevel(bloomT, smp, sampleUv, 0.0).rgb;
  let bR: vec3f = textureSampleLevel(bloomT, smp, uvR, 0.0).rgb;
  let bY: vec3f = textureSampleLevel(bloomT, smp, uvY, 0.0).rgb;
  let bCy: vec3f = textureSampleLevel(bloomT, smp, uvC, 0.0).rgb;
  let bB: vec3f = textureSampleLevel(bloomT, smp, uvB, 0.0).rgb;
  let bloom = vec3f(bR.r * 0.62 + bY.r * 0.38, bY.g * 0.30 + bC.g * 0.40 + bCy.g * 0.30, bCy.b * 0.38 + bB.b * 0.62);

  // Shining living royal-purple & amethyst cosmic nebula (undulating continuously so the Universe is NEVER static!).
  let warp = vec2f(fbm(uv * 2.2 + t * 0.038), fbm(uv * 2.2 - t * 0.032 + 4.0));
  let n = fbm(uv * 3.1 + warp * 1.75 + vec2f(t * 0.022, 0.0));
  let n2 = fbm(uv * 4.4 - warp * 1.25 + vec2f(-t * 0.026, 7.0));
  let silkFlow = turb(vec2f(uv.x * 2.8, uv.y * 1.45) + warp * 0.65, t * 0.56 * (1.0 - reduced));
  let silkBand = pow(exp(-abs(silkFlow) * 2.35), 1.25) * (0.35 + 0.65 * n);
  let glow = exp(-dh * dh * 0.34) * heartPresence;
  let uniDim = 1.0 - heartPresence;
  // Deep midnight-indigo cosmic floor (#09031A) contrasted against luminous royal-purple & amethyst nebula clouds (#4E1698..#862CE2) so the sky SHINES with 3D depth!
  var neb = mix(vec3f(0.005, 0.0015, 0.018), mix(vec3f(0.088, 0.014, 0.195), vec3f(0.045, 0.042, 0.165), uniDim), pow(max(n, 0.0), 2.15)) * (0.65 + 0.72 * glow + 0.55 * uniDim) * (1.0 + 0.20 * heat);
  neb = neb + mix(vec3f(0.068, 0.012, 0.155), vec3f(0.028, 0.095, 0.165), uniDim) * pow(max(n2, 0.0), 2.55) * (0.88 + 0.55 * uniDim);
  neb = neb + vec3f(0.092, 0.016, 0.205) * silkBand * (0.72 + 0.45 * uniDim);
  neb = neb + vec3f(0.075, 0.012, 0.068) * pow(max(n * n2, 0.0), 1.85) * glow * (0.65 + 0.14 * beat);
  neb = neb + vec3f(0.085, 0.058, 0.024) * (0.32 + 0.58 * n) * introShine * exp(-dh * dh * 0.16);
  // Dramatic dimming in Alert mode for razor clarity; rich golden/accent wash in other modes.
  neb = neb * (1.0 - 0.62 * alertBoost * rsbScene) + mix(vec3f(0.075, 0.046, 0.016), rsbAcc * 0.070, 0.28) * n * glow * rsbScene * (0.52 + 0.34 * rsbPulse);

  // Mode-specific 2026 frontier optical layers (poised & luminous, never washing out the Heart).
  var modeFx: vec3f = vec3f(0.0);
  if (rsbScene > 0.005 && reduced < 0.5) {
    let ang = atan2(toHeart.y, toHeart.x * U.v[0].z);
    if (rsbMode < 0.5) {
      // Mode 0 — EMBRACE: rippling vertical aurora curtains (Xor rotated-sine turbulence + spectral iridescence).
      let cur = turb(vec2f(uv.x * 3.4, uv.y * 0.72), t * 0.75);
      let ribbon = exp(-abs(cur) * 2.2) * smoothstep(0.95, 0.15, uv.y) * smoothstep(0.0, 0.25, uv.y);
      let irid: vec3f = 0.5 + 0.5 * cos(vec3f(0.0, 1.4, 2.9) + cur * 2.4 + uv.x * 3.2);
      modeFx = mix(vec3f(1.0, 0.56, 0.76), irid, 0.38) * ribbon * 0.16 * rsbScene * (0.60 + 0.40 * rsbPulse);
    } else if (rsbMode < 1.5) {
      // Mode 1 — ALERT: crisp Einstein-ring crimson-amber reticle lock + balanced shockwave.
      let ringLock = exp(-abs(dh - (0.50 + 0.05 * rsbPulse)) * 28.0);
      let ticks = pow(max(0.0, cos(ang * 4.0)), 18.0) * exp(-abs(dh - 0.68) * 22.0);
      modeFx = (vec3f(1.0, 0.34, 0.22) * ringLock * 0.26 + vec3f(1.0, 0.80, 0.42) * ticks * 0.22) * rsbScene;
    } else if (rsbMode < 2.5) {
      // Mode 2 — EUREKA: warm golden god-rays + gentle prism shimmer radiating from the centered Heart!
      let dither = (hash21(uv * res + fract(t) * 53.0) - 0.5) * 0.06;
      let rays = pow(max(0.0, 0.5 + 0.5 * sin(ang * 12.0 + t * 0.8 + n * 2.5 + dither)), 4.0) * exp(-dh * 0.62);
      let prism: vec3f = 0.5 + 0.5 * cos(vec3f(0.0, 2.09, 4.18) + ang * 2.0 + dh * 2.4 - t * 1.2);
      modeFx = mix(vec3f(1.0, 0.86, 0.50), prism, 0.30) * rays * 0.20 * rsbScene * (0.55 + 0.40 * shockOn + 0.25 * rsbPulse);
    } else if (rsbMode < 3.5) {
      // Mode 3 — TIMEBRIDGE: warm amber/gold interference caustic ribbons + subtle fluted glass edge.
      let c1 = turb(uv * 4.2 + vec2f(t * 0.14, -t * 0.09), t * 0.45);
      let caust = pow(max(0.0, 1.0 - abs(c1) * 1.5), 3.0) * exp(-dh * 0.45);
      let glassRim = pow(abs(fluteNorm), 6.0) * fluteMask * 0.08;
      modeFx = (mix(vec3f(1.0, 0.78, 0.40), vec3f(0.85, 0.74, 0.96), 0.22) * caust * 0.18 + vec3f(1.0, 0.90, 0.72) * glassRim) * rsbScene;
    } else {
      // Mode 4 — CONSTELLATION: 7-point golden starlight sigil + warm amber resonance ring!
      let spoke = pow(max(0.0, cos(ang * 7.0 - t * 0.4)), 24.0) * exp(-dh * 0.68);
      let sigilRing = exp(-abs(dh - 0.88) * 18.0) * (0.45 + 0.55 * rsbPulse);
      modeFx = mix(vec3f(1.0, 0.84, 0.48), vec3f(0.70, 0.92, 0.96), 0.26) * (spoke * 0.20 + sigilRing * 0.18) * rsbScene;
    }
  }

  // Dreamy rose-orchid atmospheric cushion softening the Heart's edges + subtle poised beat warmth (never pumping!).
  let heartOff: vec2f = (uv - heartUv - U.v[7].xy) * corr;
  let da = length(heartOff) / (unitUv * 0.78);
  let aura = exp(-da * da * 0.88) * (0.064 + 0.014 * beat + 0.045 * surge * (1.0 - 0.6 * reduced) + 0.068 * introGold + (0.11 * (0.68 + 0.32 * rsbPulse) - 0.03 * rsbFreeze) * rsbScene) * (1.0 + 0.18 * heat) * heartPresence;
  let anamorphic = exp(-abs(heartOff.y) / (unitUv * 0.065)) * exp(-abs(heartOff.x) / (unitUv * 1.45)) * (0.11 * rsbScene * (0.55 + 0.35 * shockOn + 0.25 * rsbPulse)) * (1.0 - 0.5 * reduced) * heartPresence;
  let auraTone: vec3f = mix(vec3f(0.92, 0.26, 0.66), mix(vec3f(1.0, 0.82, 0.48), rsbAcc, 0.22 * rsbScene), max(introGold, max(U.v[7].z * min(surge * 3.0, 1.0), rsbScene)));
  let shockCol: vec3f = mix(vec3f(1.0, 0.84, 0.48), rsbAcc, 0.28) * shockBand * (0.14 + 0.08 * rsbImp);
  var col = (neb + phys + modeFx + hdr * (1.0 + U.v[1].z * 0.06 + 0.04 * rsbScene) + bloom * (0.42 + 0.12 * rsbScene)) * kerrShadow
          + kerrGlow + auraTone * (aura + anamorphic * 0.5) + shockCol;

  // Shooting stars carry real events: a bright head and a tail that tapers to a hair.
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
      let f = clamp(1.0 - behind / 0.26, 0.0, 1.0) * step(0.0, behind);
      let w = 0.55 + 1.75 * f;
      let streak = exp(-dist * dist / (w * w)) * f * f * 1.65 + exp(-dist * dist / (10.0 * w * w)) * f * f * 0.28;
      let hp = (ab.xy + (ab.zw - ab.xy) * min(head, 1.0) - uv) * corr;
      let db = length(hp) * res.y / dpr;
      let star = (exp(-db * db / 10.0) * 3.1 + exp(-db * db / 100.0) * 0.48) * step(head, 1.0);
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
      let w = 0.35 + 0.9 * f;
      let streak = exp(-dist * dist / (w * w)) * f * f * 0.95 + exp(-dist * dist / (12.0 * w * w)) * f * f * 0.14;
      let hp = (ab.xy + (ab.zw - ab.xy) * min(hd.x, 1.0) - uv) * corr;
      let db = length(hp) * res.y / dpr;
      let star = (exp(-db * db / 6.0) * 1.7 + exp(-db * db / 60.0) * 0.22) * step(hd.x, 1.0);
      col = col + vec3f(0.88, 0.82, 1.0) * (streak + star) * hd.y;
    }
  }

  // Velvet HDR compression: soft tanh blend preserves deep rose-magenta & purple saturation (never chalky grey!) plus EDR headroom.
  let softHdr: vec3f = tanh(col * 0.78);
  let edrHeadroom: vec3f = max(col - vec3f(0.95), vec3f(0.0)) * max(0.0, edrPeak - 1.0) * 0.42;
  col = mix(aces(col), softHdr, max(0.45, 0.65 * rsbScene));
  // Subtle anamorphic edge vignette + organic 35mm micro-grain.
  let edgeDist = length((uv - vec2f(0.5, 0.5)) * vec2f(1.15, 1.0));
  let filmVig = 1.0 - (0.18 + 0.16 * alertBoost * rsbScene) * pow(clamp(edgeDist * 1.12, 0.0, 1.3), 2.4);
  col = col * filmVig * (1.0 - 0.18 * pow(clamp(dh / 3.4, 0.0, 1.3), 2.2)) * (1.0 - 0.12 * U.v[3].w);
  col = col + (hash21(uv * res + fract(t) * 97.0) - 0.5) * 0.014;
  var out = pow(max(col, vec3f(0.0)), vec3f(1.0 / 2.2)) + edrHeadroom;

  // Words float on glass: the bloom chain is already a blur of the field.
  let px = U.v[6].x;
  let gt = U.v[8].x;
  if (U.v[6].w > 0.5) {
    // On phones the universe stays luminous above the docked conversation, and full-bright during RSB center-stage.
    out = out * mix(1.0, 0.68 + 0.32 * rsbScene, smoothstep(0.27, 0.41, uv.y));
  } else if (px > 0.0 || gt > 0.0) {
    let frost = pow(aces(bloom * 0.95 + hdr * 0.22 + neb), vec3f(1.0 / 2.2));
    let g = min(mix(out, frost, 0.44) * (0.72 + 0.14 * heat) + vec3f(0.028, 0.010, 0.054), vec3f(0.26, 0.16, 0.36));
    var m = 0.0;
    if (px > 0.0) { m = smoothstep(px - 0.0012, px + 0.0012, uv.x); }
    if (gt > 0.0) { m = max(m, smoothstep(gt - 0.03, gt + 0.03, uv.y)); }
    out = mix(out, g, m);
    if (px > 0.0) {
      let sx = (uv.x - px) * res.x / dpr;
      let pulse = 0.72 + 0.28 * sin(uv.y * 28.0 - t * 4.5) * heat;
      out = out + vec3f(0.86, 0.58, 1.0) * exp(-sx * sx / 2.6) * (0.055 + 0.22 * heat) * pulse;
    }
  }
  return vec4f(out, 1.0);
}
`;
