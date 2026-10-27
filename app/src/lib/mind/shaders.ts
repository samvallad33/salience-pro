// The Engram Field, in WGSL. The heart is the main thing: it beats and glows at
// the centre of the open area, and nothing ever spreads from it as a wave or a
// ring. The user's memories are small lights around it, dim until the cursor or
// typing wakes them, and fine dust reaches every edge of the window. Threads of
// light carry real events between the field and the chat, and the chat sits on
// frosted glass the composite pass renders from the bloom chain. Gold means one
// thing (the past came back) and teal one thing (another AI).
//
// Uniform lanes (U.v[n]); every position is in device pixels unless it says uv:
//  0 res.x res.y aspect dpr              1 time dt breath reduced
//  2 cursor.xy cursorOn heat             3 heart.xy unit idle
//  4 - - - wake                          5 beat surge - thinking
//  6 panelX(uv) glass gain narrow        7 lean.xy(uv) surgeGold orbCount
//  8 glassTop(uv) - - -                  9-16 four threads: (a.uv b.uv) (head alpha colour -)
// 17-20 two quiet shooting stars that cross the open sky at rest: (a.uv b.uv) (head alpha - -)
// Cell: a = x y z rnd; c.w = 0 dust (screen uv), 1 heart (local units), 2 halo dust (local units)
// Orb:  a = x y radius alpha, b = rgb glow, c = gold swell focus teal

const COMMON = /* wgsl */ `
struct Uni { v: array<vec4f, 24> }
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
  var px: vec2f;
  var size: f32;
  var col: vec3f;
  if (c.c.w > 0.5 && c.c.w < 1.5) {
    // The heart: lub-dub, one big beat when something matters.
    var lp = c.a.xy;
    lp = lp + vec2f(sin(lp.y * 9.0 + t * 0.8 + c.a.w * 6.28), cos(lp.x * 8.0 - t * 0.7 + c.a.w * 4.0)) * 0.004;
    // Even the big beat for something that came back is a warm glow, never a flash.
    // A steady heartbeat: a gentle swell of light that never pulls the eye from the conversation.
    px = heart + vec2f(lp.x, -lp.y) * unit * (1.0 + 0.015 * beat + 0.03 * surge);
    size = (1.0 + 0.3 * beat + 0.3 * surge) * dpr;
    let core = 1.0 - smoothstep(0.0, 0.2, length(c.a.xy));
    col = mix(vec3f(0.78, 0.55, 1.0), vec3f(1.0, 0.42, 0.66), 0.3 + 0.55 * core) * (0.17 + 0.12 * beat + 0.12 * surge)
        + vec3f(1.0, 0.83, 0.54) * surge * U.v[7].z * 0.18;
    col = col * smoothstep(0.0, 0.12, wake) * (1.0 + 0.7 * U.v[2].w);
  } else {
    var d: f32;
    let depth = c.a.z;
    if (c.c.w > 1.5) {
      // Halo dust turns slowly around the heart, faster near it, like a living disc.
      let r = length(c.a.xy);
      let a = atan2(c.a.y, c.a.x) + t * 0.05 / (0.4 + r) * (1.0 - U.v[1].w);
      px = heart + vec2f(cos(a), -sin(a)) * r * unit;
      d = r;
    } else {
      // Dust rides a slow current across the whole sky, so the field is never still.
      let calm = 1.0 - U.v[1].w;
      var uv = c.a.xy + vec2f(sin(t * 0.05 + c.a.w * 40.0), cos(t * 0.043 + c.a.w * 31.0)) * 0.009 * calm;
      uv = uv + vec2f(sin(c.a.y * 6.0 + t * 0.07 + depth * 3.0), cos(c.a.x * 5.0 - t * 0.06)) * 0.007 * calm;
      uv = uv + (U.v[2].xy / U.v[0].xy - 0.5) * (depth - 0.5) * 0.01 * U.v[2].z;
      px = uv * U.v[0].xy;
      d = distance(px, heart) / unit;
    }
    var exc = 0.0;
    // Typing: the whole field comes alive at once, sparks catching everywhere. No waves, no rings.
    let heat = U.v[2].w;
    let spark = step(0.92, hash21(vec2f(c.a.w * 97.0, floor(t * 9.0 + c.a.w * 7.0))));
    exc = exc + heat * (0.05 + 0.85 * spark);
    let tw = 0.4 + 0.6 * sin(t * (0.6 + c.a.w * 1.7) + c.a.w * 60.0);
    let near = exp(-d * d * 0.9);
    let seen = 1.0 - smoothstep(wake * 3.4 - 0.5, wake * 3.4, d);
    size = (0.6 + 1.1 * depth + 1.2 * exc) * dpr;
    let tint = mix(vec3f(0.60, 0.58, 1.0), vec3f(0.88, 0.78, 1.0), c.a.w);
    // The halo breathes with the heart, quietly: every grain at once, never a ring.
    col = tint * (0.026 * tw * (0.4 + 0.6 * depth) + 0.04 * near * (1.0 + 0.35 * beat) + exc * 0.5) * seen;
    // About one grain in 150 is a firefly: bigger, slowly pulsing, wandering on its own path.
    let fire = step(0.9934, fract(c.a.w * 7919.0 + depth * 13.0));
    if (fire > 0.5) {
      let ph = t * (0.25 + 0.35 * depth) + c.a.w * 40.0;
      let pulse = pow(0.5 + 0.5 * sin(ph), 3.0);
      px = px + vec2f(sin(t * 0.21 + c.a.w * 90.0), cos(t * 0.17 + depth * 50.0)) * 26.0 * dpr * (1.0 - U.v[1].w);
      size = (1.6 + 1.6 * pulse + exc) * dpr;
      let warm = mix(vec3f(0.80, 0.70, 1.0), vec3f(0.55, 0.95, 0.90), step(0.7, depth));
      col = warm * (0.05 + 0.5 * pulse) * seen;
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
  return vec4f(i.col * exp(-r2 * 4.0), 0.0);
}
`;

/** One light per memory: a small star at rest; swollen, a lit glass orb. Gold means it came back. */
export const ORBS = COMMON + QUAD + /* wgsl */ `
struct Orb { a: vec4f, b: vec4f, c: vec4f }
@group(0) @binding(1) var<storage, read> orbs: array<Orb>;
struct VO { @builtin(position) pos: vec4f, @location(0) q: vec2f, @location(1) @interpolate(flat) i: u32 }
const EXTENT: f32 = 3.2;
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
  let gold = vec3f(1.0, 0.83, 0.54);
  let teal = vec3f(0.30, 0.95, 0.82);
  let sw = o.c.y;
  var base = mix(o.b.rgb, gold, max(sw, 0.7 * o.c.x));
  base = mix(base, teal, o.c.w);
  // At rest a memory is a small light: a bright point with a soft glow around it.
  let star = base * (exp(-r * r * 5.0) * 1.1 + exp(-r * r * 0.7) * 0.16) * (0.45 + o.b.w)
           + vec3f(1.0) * exp(-r * r * 16.0) * 0.45 * o.b.w;
  // Swollen, it becomes a lit glass orb: light from the upper left, a soft specular, a darker limb.
  var orb = base * exp(-r * r * 1.9) * 0.12;
  if (r < 1.0 && sw > 0.001) {
    let n = vec3f(i.q.x, i.q.y, sqrt(max(0.0, 1.0 - r * r)));
    let l = normalize(vec3f(-0.45, 0.55, 0.75));
    let diff = max(dot(n, l), 0.0);
    let spec = pow(max(dot(reflect(-l, n), vec3f(0.0, 0.0, 1.0)), 0.0), 22.0);
    orb = orb + (base * (0.06 + 0.3 * diff) + vec3f(1.0) * spec * 0.28) * (1.0 - smoothstep(0.86, 1.0, r));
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

/** Final image: nebula, heart aura, threads, one ripple, bloom, the seam, and the glass under the chat. */
export const COMPOSITE = COMMON + FULLSCREEN + /* wgsl */ `
@group(0) @binding(1) var hdrT: texture_2d<f32>;
@group(0) @binding(2) var bloomT: texture_2d<f32>;
@group(0) @binding(3) var smp: sampler;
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
  let hdr = textureSampleLevel(hdrT, smp, uv, 0.0).rgb;
  let bloom = textureSampleLevel(bloomT, smp, uv, 0.0).rgb;

  // A slow nebula that fills the window, warmest around the heart.
  let dh = length((uv - heartUv) * corr) / unitUv;
  let warp = vec2f(fbm(uv * 2.2 + t * 0.024), fbm(uv * 2.2 - t * 0.02 + 4.0));
  let n = fbm(uv * 3.1 + warp * 1.6 + vec2f(t * 0.012, 0.0));
  let glow = exp(-dh * dh * 0.32);
  let heat = U.v[2].w;
  // At rest the field is dim so the heart leads; while you type the whole sky lifts and glows.
  var neb = mix(vec3f(0.006, 0.003, 0.016), vec3f(0.05, 0.02, 0.1), n * n) * (0.4 + 0.85 * glow) * (1.0 + 0.8 * heat);
  neb = neb + vec3f(0.01, 0.05, 0.06) * pow(fbm(uv * 4.0 - warp + 7.0), 3.0) * 0.7;

  // The heart's aura glows with each beat and leans toward the chat while you type. It never spreads as a ring.
  let da = length((uv - heartUv - U.v[7].xy) * corr) / (unitUv * 0.62);
  let aura = exp(-da * da) * (0.09 + 0.05 * beat + 0.08 * surge * (1.0 - 0.6 * reduced)) * (1.0 + 0.9 * heat);
  var col = neb + hdr * (1.0 + U.v[1].z * 0.08) + bloom * 0.5
          + mix(vec3f(0.62, 0.32, 0.9), vec3f(1.0, 0.75, 0.42), U.v[7].z * min(surge * 3.0, 1.0)) * aura;

  // Shooting stars carry real events: a bright head and a tail that tapers to a hair, leaving
  // nothing behind. Past the target (head > 1) the tail drains into it.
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
      let f = clamp(1.0 - behind / 0.22, 0.0, 1.0) * step(0.0, behind);
      let w = 0.5 + 1.6 * f;
      let streak = exp(-dist * dist / (w * w)) * f * f * 1.5 + exp(-dist * dist / (9.0 * w * w)) * f * f * 0.22;
      let hp = (ab.xy + (ab.zw - ab.xy) * min(head, 1.0) - uv) * corr;
      let db = length(hp) * res.y / dpr;
      let star = (exp(-db * db / 10.0) * 2.8 + exp(-db * db / 90.0) * 0.4) * step(head, 1.0);
      col = col + tone(hd.z) * (streak + star) * hd.y;
    }
  }

  // Two quiet shooting stars cross the open sky at rest: thinner and dimmer than the ones that carry events.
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
      let streak = exp(-dist * dist / (w * w)) * f * f * 0.9 + exp(-dist * dist / (12.0 * w * w)) * f * f * 0.12;
      let hp = (ab.xy + (ab.zw - ab.xy) * min(hd.x, 1.0) - uv) * corr;
      let db = length(hp) * res.y / dpr;
      let star = (exp(-db * db / 6.0) * 1.6 + exp(-db * db / 60.0) * 0.2) * step(hd.x, 1.0);
      col = col + vec3f(0.86, 0.80, 1.0) * (streak + star) * hd.y;
    }
  }

  col = aces(col);
  col = col * (1.0 - 0.3 * pow(clamp(dh / 3.2, 0.0, 1.3), 2.2)) * (1.0 - 0.15 * U.v[3].w);
  col = col + (hash21(uv * res + fract(t) * 97.0) - 0.5) * 0.012;
  var out = pow(max(col, vec3f(0.0)), vec3f(1.0 / 2.2));

  // Words float on glass: the bloom chain is already a blur of the field, dimmed after the
  // display curve so they always sit on dark. Talk's glass is a column on the right; the
  // overview's rises from the bottom to just under the sky band.
  let px = U.v[6].x;
  let gt = U.v[8].x;
  if (U.v[6].w > 0.5) {
    out = out * 0.24;
  } else if (px > 0.0 || gt > 0.0) {
    // The field carries on under the words, softened like frosted glass with a little lavender
    // light in it. Capped, so however bright the sky gets, the words above it stay easy to read.
    let frost = pow(aces(bloom * 0.9 + hdr * 0.2 + neb), vec3f(1.0 / 2.2));
    let g = min(mix(out, frost, 0.45) * (0.7 + 0.18 * heat) + vec3f(0.046, 0.038, 0.08), vec3f(0.26));
    var m = 0.0;
    if (px > 0.0) { m = smoothstep(px - 0.0006, px + 0.0006, uv.x); }
    if (gt > 0.0) { m = max(m, smoothstep(gt - 0.03, gt + 0.03, uv.y)); }
    out = mix(out, g, m);
    if (px > 0.0) {
      // The seam between field and chat: a living membrane that brightens while you type.
      let sx = (uv.x - px) * res.x / dpr;
      let pulse = 0.65 + 0.35 * sin(uv.y * 38.0 - t * 6.0) * heat;
      out = out + vec3f(0.55, 0.42, 1.0) * exp(-sx * sx / 1.2) * (0.12 + 0.55 * heat) * pulse;
    }
  }
  return vec4f(out, 1.0);
}
`;
