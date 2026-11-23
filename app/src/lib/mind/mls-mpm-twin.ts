// #3 MLS-MPM Liquid-Glass & Non-Newtonian Phase-Shifting Cosmic Heart.
// WebGPU Compute:
//   - Split buffers (zero vertex-stage storage bindings for Compatibility/mobile conformance):
//       ParticleRenderBuffer (32B, STORAGE | VERTEX) + ParticleSimBuffer (64B, STORAGE)
//   - Power-of-two fixed-point atomic<i32> scatter (FP_SCALE = 65536.0)
//   - 4 ordered dispatches inside 1 GPUComputePassEncoder per substep (2 substeps/frame)
// WebGL2 Raster-Compute Twin:
//   - 48^3 grid flattened into a 384x288 (8x6 tile) RGBA16F atlas (zero sampler3D/RGBA32F)
//   - Pass 1: P2G via gl.POINTS hardware additive ROP blending (gl.ONE, gl.ONE)
//   - Pass 2: Grid Solve fullscreen fragment quad
//   - Pass 3: G2P via Transform Feedback (gl.RASTERIZER_DISCARD) -> HDR splat render!

import type { MindGraphicsContext } from './graphics-tier';

export type MpmEmotionalPhase = 'liquid' | 'viscoelastic' | 'shatter';

export const MLS_MPM_COMPUTE_WGSL = /* wgsl */ `
struct MpmUniforms {
  gridDim: u32,
  particleCount: u32,
  dt: f32,
  phaseMode: f32, // 0=liquid silk, 1=viscoelastic stress, 2=crystalline shatter
  shatterImpulse: f32,
  beat: f32,
  rsbEnergy: f32,
  time: f32,
};

struct ParticleRender {
  pos_mass: vec4<f32>,  // xyz in [0,1]^3 normalized domain, w = mass (1.0)
  vel_phase: vec4<f32>, // xyz velocity, w = speed / fracture energy
};

struct ParticleSim {
  c0: vec4<f32>,
  c1: vec4<f32>,
  c2: vec4<f32>,
  rest: vec4<f32>, // xy = sculptural heart target uv offset, z = shellF, w = rnd
};

struct GridCellAtomic {
  vx: atomic<i32>,
  vy: atomic<i32>,
  vz: atomic<i32>,
  m: atomic<i32>,
};

struct GridCellFloat {
  vel: vec4<f32>, // xyz velocity, w = mass
};

const FP_SCALE: f32 = 65536.0;
const INV_FP_SCALE: f32 = 1.0 / 65536.0;

@group(0) @binding(0) var<uniform> u: MpmUniforms;
@group(0) @binding(1) var<storage, read_write> pRender: array<ParticleRender>;
@group(0) @binding(2) var<storage, read_write> pSim: array<ParticleSim>;
@group(0) @binding(3) var<storage, read_write> gridAtomic: array<GridCellAtomic>;
@group(0) @binding(4) var<storage, read_write> gridVel: array<GridCellFloat>;

@compute @workgroup_size(64)
fn clearGrid(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let total = u.gridDim * u.gridDim * u.gridDim;
  if (idx >= total) { return; }
  atomicStore(&gridAtomic[idx].vx, 0);
  atomicStore(&gridAtomic[idx].vy, 0);
  atomicStore(&gridAtomic[idx].vz, 0);
  atomicStore(&gridAtomic[idx].m, 0);
}

@compute @workgroup_size(64)
fn p2gScatter(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= u.particleCount) { return; }

  let pr = pRender[i];
  let ps = pSim[i];
  let gDim = f32(u.gridDim);
  let pos = clamp(pr.pos_mass.xyz, vec3<f32>(0.04), vec3<f32>(0.96)) * gDim;
  let vel = clamp(pr.vel_phase.xyz, vec3<f32>(-2.5), vec3<f32>(2.5));
  let mass = pr.pos_mass.w;

  let base = vec3<i32>(floor(pos - 0.5));
  let fx = pos - vec3<f32>(base);
  var w: array<vec3<f32>, 3>;
  w[0] = 0.5 * (1.5 - fx) * (1.5 - fx);
  w[1] = 0.75 - (fx - 1.0) * (fx - 1.0);
  w[2] = 0.5 * (fx - 0.5) * (fx - 0.5);

  let C = mat3x3<f32>(ps.c0.xyz, ps.c1.xyz, ps.c2.xyz);
  let iMax = i32(u.gridDim) - 1;

  for (var gx: i32 = 0; gx < 3; gx++) {
    for (var gy: i32 = 0; gy < 3; gy++) {
      for (var gz: i32 = 0; gz < 3; gz++) {
        let weight = w[gx].x * w[gy].y * w[gz].z;
        let ix = clamp(base.x + gx, 0, iMax);
        let iy = clamp(base.y + gy, 0, iMax);
        let iz = clamp(base.z + gz, 0, iMax);
        let idx = u32((iz * i32(u.gridDim) + iy) * i32(u.gridDim) + ix);

        let dpos = (vec3<f32>(f32(ix), f32(iy), f32(iz)) - pos) / gDim;
        let q = (vel + C * dpos) * (weight * mass);
        let fm = i32(clamp(weight * mass * FP_SCALE, 0.0, 20000000.0));
        atomicAdd(&gridAtomic[idx].m, fm);
        atomicAdd(&gridAtomic[idx].vx, i32(clamp(q.x * FP_SCALE, -20000000.0, 20000000.0)));
        atomicAdd(&gridAtomic[idx].vy, i32(clamp(q.y * FP_SCALE, -20000000.0, 20000000.0)));
        atomicAdd(&gridAtomic[idx].vz, i32(clamp(q.z * FP_SCALE, -20000000.0, 20000000.0)));
      }
    }
  }
}

@compute @workgroup_size(64)
fn gridSolve(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let n = u.gridDim;
  let total = n * n * n;
  if (idx >= total) { return; }

  let rawM = f32(atomicLoad(&gridAtomic[idx].m)) * INV_FP_SCALE;
  if (rawM <= 1e-6) {
    gridVel[idx].vel = vec4<f32>(0.0);
    return;
  }

  let vx = f32(atomicLoad(&gridAtomic[idx].vx)) * INV_FP_SCALE / rawM;
  let vy = f32(atomicLoad(&gridAtomic[idx].vy)) * INV_FP_SCALE / rawM;
  let vz = f32(atomicLoad(&gridAtomic[idx].vz)) * INV_FP_SCALE / rawM;

  let z = idx / (n * n);
  let rem = idx - z * n * n;
  let y = rem / n;
  let x = rem - y * n;
  let cellUv = (vec3<f32>(f32(x), f32(y), f32(z)) + 0.5) / f32(n);
  let toCenter = vec3<f32>(0.5, 0.5, 0.5) - cellUv;

  // Phase physics: 0 = fluid cohesion, 1 = viscoelastic shear curl, 2 = supersedes radial crystalline shatter.
  let drag = mix(0.985, 0.94, step(0.5, u.phaseMode) * step(u.phaseMode, 1.5));
  let swirl = vec3<f32>(-toCenter.y, toCenter.x, 0.0) * (0.28 * u.rsbEnergy + 0.16 * step(0.5, u.phaseMode));
  let radial = normalize(toCenter + vec3<f32>(1e-4, 1e-4, 1e-4));
  let shatterVec = -radial * (u.shatterImpulse * 1.45);
  let restore = toCenter * (0.14 + 0.18 * u.beat - 0.9 * u.shatterImpulse);

  var nv = (vec3<f32>(vx, vy, vz) + (restore + swirl + shatterVec) * u.dt) * drag;

  // Boundary clamp inside [0, 1]^3 domain.
  if (x <= 2u && nv.x < 0.0) { nv.x = 0.0; }
  if (x >= n - 3u && nv.x > 0.0) { nv.x = 0.0; }
  if (y <= 2u && nv.y < 0.0) { nv.y = 0.0; }
  if (y >= n - 3u && nv.y > 0.0) { nv.y = 0.0; }
  if (z <= 2u && nv.z < 0.0) { nv.z = 0.0; }
  if (z >= n - 3u && nv.z > 0.0) { nv.z = 0.0; }

  gridVel[idx].vel = vec4<f32>(clamp(nv, vec3<f32>(-2.5), vec3<f32>(2.5)), rawM);
}

@compute @workgroup_size(64)
fn g2pAdvect(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= u.particleCount) { return; }

  let pr = pRender[i];
  var ps = pSim[i];
  let gDim = f32(u.gridDim);
  let pos = clamp(pr.pos_mass.xyz, vec3<f32>(0.04), vec3<f32>(0.96)) * gDim;
  let base = vec3<i32>(floor(pos - 0.5));
  let fx = pos - vec3<f32>(base);
  var w: array<vec3<f32>, 3>;
  w[0] = 0.5 * (1.5 - fx) * (1.5 - fx);
  w[1] = 0.75 - (fx - 1.0) * (fx - 1.0);
  w[2] = 0.5 * (fx - 0.5) * (fx - 0.5);

  var newVel = vec3<f32>(0.0);
  var c0 = vec3<f32>(0.0);
  var c1 = vec3<f32>(0.0);
  var c2 = vec3<f32>(0.0);
  let iMax = i32(u.gridDim) - 1;

  for (var gx: i32 = 0; gx < 3; gx++) {
    for (var gy: i32 = 0; gy < 3; gy++) {
      for (var gz: i32 = 0; gz < 3; gz++) {
        let weight = w[gx].x * w[gy].y * w[gz].z;
        let ix = clamp(base.x + gx, 0, iMax);
        let iy = clamp(base.y + gy, 0, iMax);
        let iz = clamp(base.z + gz, 0, iMax);
        let idx = u32((iz * i32(u.gridDim) + iy) * i32(u.gridDim) + ix);
        let gv = gridVel[idx].vel.xyz;
        let dpos = (vec3<f32>(f32(ix), f32(iy), f32(iz)) - pos) / gDim;
        newVel += gv * weight;
        let scaled = 4.0 * weight * gv;
        c0 += scaled * dpos.x;
        c1 += scaled * dpos.y;
        c2 += scaled * dpos.z;
      }
    }
  }

  // Pull softly back toward each particle's sculpted Heart equilibrium after phase shock decays.
  let targetPos = vec3<f32>(0.5 + ps.rest.x, 0.5 + ps.rest.y, 0.5 + (ps.rest.z - 0.5) * 0.28);
  let attractK = mix(3.4, 0.25, clamp(u.shatterImpulse * 1.4, 0.0, 0.95));
  newVel += (targetPos - pr.pos_mass.xyz) * attractK * u.dt;
  newVel = clamp(newVel, vec3<f32>(-2.2), vec3<f32>(2.2));

  let nextPos = clamp(pr.pos_mass.xyz + newVel * u.dt, vec3<f32>(0.04), vec3<f32>(0.96));
  pRender[i].pos_mass = vec4<f32>(nextPos, pr.pos_mass.w);
  pRender[i].vel_phase = vec4<f32>(newVel, clamp(length(newVel) * 1.6 + u.shatterImpulse, 0.0, 2.0));

  let stiff = mix(1.0, 0.65, step(1.5, u.phaseMode));
  ps.c0 = vec4<f32>(c0 * stiff, 0.0);
  ps.c1 = vec4<f32>(c1 * stiff, 0.0);
  ps.c2 = vec4<f32>(c2 * stiff, 0.0);
  pSim[i] = ps;
}
`;

// Zero vertex-stage storage bindings: reads ParticleRender exclusively as vertex stepMode='instance'!
export const MLS_MPM_RENDER_WGSL = /* wgsl */ `
struct RenderUniforms {
  screenRes: vec2<f32>,
  heartCenterPx: vec2<f32>,
  heartUnitPx: f32,
  dpr: f32,
  gain: f32,
  rsbEnergy: f32,
};

struct VO {
  @builtin(position) pos: vec4<f32>,
  @location(0) q: vec2<f32>,
  @location(1) col: vec3<f32>,
};

@group(0) @binding(0) var<uniform> ru: RenderUniforms;

@vertex fn vs(
  @location(0) quadPos: vec2<f32>,
  @location(1) posMass: vec4<f32>,
  @location(2) velPhase: vec4<f32>
) -> VO {
  var o: VO;
  let local = (posMass.xy - vec2<f32>(0.5)) * 1.18;
  let px = ru.heartCenterPx + vec2<f32>(local.x, -local.y) * ru.heartUnitPx;
  let speed = velPhase.w;
  let sz = (0.9 + min(speed, 1.5) * 0.65) * ru.dpr;
  let ndc = vec2<f32>(px.x / ru.screenRes.x * 2.0 - 1.0, 1.0 - px.y / ru.screenRes.y * 2.0);
  o.pos = vec4<f32>(ndc + quadPos * sz * 2.0 / ru.screenRes, 0.0, 1.0);
  o.q = quadPos;
  let liquid = vec3<f32>(0.96, 0.56, 0.70);
  let crystal = vec3<f32>(1.15, 0.86, 0.54);
  let motionGlow = smoothstep(0.14, 0.85, speed) * 0.044;
  o.col = mix(liquid, crystal, clamp(speed * 0.52 + ru.rsbEnergy * 0.65, 0.0, 1.0)) * motionGlow * ru.gain;
  return o;
}

@fragment fn fs(i: VO) -> @location(0) vec4<f32> {
  let r2 = dot(i.q, i.q);
  if (r2 > 1.0) { discard; }
  return vec4<f32>(i.col * exp(-r2 * 4.2), 0.0);
}
`;

// WebGL2 Raster-Compute Twin (48^3 flattened to 384x288 8x6 tile atlas)
const GL_MPM_P2G_VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 aPosMass;
layout(location=1) in vec4 aVelPhase;
out vec4 vMomentumMass;
vec2 sliceToAtlasUv(vec3 p48){
  float zSlice = clamp(floor(p48.z + 0.5), 0.0, 47.0);
  float col = mod(zSlice, 8.0);
  float row = floor(zSlice / 8.0);
  vec2 px = vec2(col * 48.0 + clamp(p48.x, 0.0, 47.0) + 0.5, row * 48.0 + clamp(p48.y, 0.0, 47.0) + 0.5);
  return px / vec2(384.0, 288.0);
}
void main(){
  vec3 p48 = clamp(aPosMass.xyz, vec3(0.04), vec3(0.96)) * 47.0;
  // 8-corner jitter across trilinear footprint via gl_InstanceID [0..7]
  vec3 corner = vec3(float(gl_InstanceID & 1), float((gl_InstanceID >> 1) & 1), float((gl_InstanceID >> 2) & 1));
  vec3 f = fract(p48);
  vec3 wc = mix(1.0 - f, f, corner);
  float w = wc.x * wc.y * wc.z * aPosMass.w;
  vec2 uv = sliceToAtlasUv(floor(p48) + corner);
  gl_PointSize = 1.0;
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
  vMomentumMass = vec4(clamp(aVelPhase.xyz, vec3(-2.5), vec3(2.5)) * w, w);
}
`;

const GL_MPM_P2G_FS = `#version 300 es
precision highp float;
in vec4 vMomentumMass;
out vec4 fragColor;
void main(){ fragColor = vMomentumMass; }
`;

const GL_FULL_VS = `#version 300 es
precision highp float;
out vec2 uv;
void main(){
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2.0 - 1.0;
  gl_Position = vec4(p, 0.0, 1.0);
  uv = p * 0.5 + 0.5;
}
`;

const GL_MPM_SOLVE_FS = `#version 300 es
precision highp float;
uniform sampler2D uGridRaw;
uniform vec4 uMpm; // dt, phaseMode, shatterImpulse, rsbEnergy
in vec2 uv;
out vec4 fragColor;
void main(){
  vec4 cell = texture(uGridRaw, uv);
  if (cell.w <= 0.0001) { fragColor = vec4(0.0); return; }
  vec3 vel = cell.xyz / cell.w;
  vec2 tile = floor(uv * vec2(8.0, 6.0));
  vec2 local = fract(uv * vec2(8.0, 6.0));
  float zNorm = (tile.y * 8.0 + tile.x) / 47.0;
  vec3 toCenter = vec3(0.5) - vec3(local, zNorm);
  float drag = mix(0.985, 0.94, step(0.5, uMpm.y) * step(uMpm.y, 1.5));
  vec3 swirl = vec3(-toCenter.y, toCenter.x, 0.0) * (0.28 * uMpm.w + 0.16 * step(0.5, uMpm.y));
  vec3 shatterVec = -normalize(toCenter + vec3(1e-4)) * (uMpm.z * 1.45);
  vec3 restore = toCenter * (0.14 - 0.9 * uMpm.z);
  vec3 nv = clamp((vel + (restore + swirl + shatterVec) * uMpm.x) * drag, vec3(-2.5), vec3(2.5));
  fragColor = vec4(nv, cell.w);
}
`;

const GL_MPM_G2P_VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 aPosMass;
layout(location=1) in vec4 aVelPhase;
layout(location=2) in vec4 aRest;
uniform sampler2D uGridVel;
uniform vec4 uMpm; // dt, phaseMode, shatterImpulse, rsbEnergy
out vec4 vNextPosMass;
out vec4 vNextVelPhase;
vec3 sampleAtlas(vec3 posNorm){
  vec3 p48 = clamp(posNorm, vec3(0.04), vec3(0.96)) * 47.0;
  float z0 = floor(p48.z);
  float z1 = min(47.0, z0 + 1.0);
  float fz = fract(p48.z);
  vec2 uv0 = vec2(mod(z0, 8.0) * 48.0 + p48.x + 0.5, floor(z0 / 8.0) * 48.0 + p48.y + 0.5) / vec2(384.0, 288.0);
  vec2 uv1 = vec2(mod(z1, 8.0) * 48.0 + p48.x + 0.5, floor(z1 / 8.0) * 48.0 + p48.y + 0.5) / vec2(384.0, 288.0);
  return mix(texture(uGridVel, uv0).xyz, texture(uGridVel, uv1).xyz, fz);
}
void main(){
  vec3 gridV = sampleAtlas(aPosMass.xyz);
  vec3 target = vec3(0.5 + aRest.x, 0.5 + aRest.y, 0.5 + (aRest.z - 0.5) * 0.28);
  float attractK = mix(3.4, 0.25, clamp(uMpm.z * 1.4, 0.0, 0.95));
  vec3 nv = clamp(mix(aVelPhase.xyz, gridV, 0.85) + (target - aPosMass.xyz) * attractK * uMpm.x, vec3(-2.2), vec3(2.2));
  vec3 np = clamp(aPosMass.xyz + nv * uMpm.x, vec3(0.04), vec3(0.96));
  vNextPosMass = vec4(np, aPosMass.w);
  vNextVelPhase = vec4(nv, clamp(length(nv) * 1.6 + uMpm.z, 0.0, 2.0));
}
`;

const GL_MPM_DUMMY_FS = `#version 300 es
precision highp float;
out vec4 o;
void main(){ o = vec4(0.0); }
`;

const GL_MPM_SPLAT_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aQuad;
layout(location=1) in vec4 aPosMass;
layout(location=2) in vec4 aVelPhase;
uniform vec4 uView; // resX, resY, centerX, centerY
uniform vec4 uScale; // unitPx, dpr, gain, rsbEnergy
out vec2 vQ;
out vec3 vCol;
void main(){
  vec2 local = (aPosMass.xy - vec2(0.5)) * 1.18;
  vec2 px = uView.zw + vec2(local.x, -local.y) * uScale.x;
  float speed = aVelPhase.w;
  float sz = (0.9 + min(speed, 1.5) * 0.65) * uScale.y;
  vec2 ndc = vec2(px.x / uView.x * 2.0 - 1.0, 1.0 - px.y / uView.y * 2.0);
  gl_Position = vec4(ndc + aQuad * sz * 2.0 / uView.xy, 0.0, 1.0);
  vQ = aQuad;
  float motionGlow = smoothstep(0.14, 0.85, speed) * 0.044;
  vCol = mix(vec3(0.96, 0.56, 0.70), vec3(1.15, 0.86, 0.54), clamp(speed * 0.52 + uScale.w * 0.65, 0.0, 1.0)) * motionGlow * uScale.z;
}
`;

const GL_MPM_SPLAT_FS = `#version 300 es
precision highp float;
in vec2 vQ;
in vec3 vCol;
out vec4 fragColor;
void main(){
  float r2 = dot(vQ, vQ);
  if (r2 > 1.0) discard;
  fragColor = vec4(vCol * exp(-r2 * 4.2), 0.0);
}
`;

function seedMpmHeartParticles(count: number): {
  renderInit: Float32Array;
  simInit: Float32Array;
  restOnly: Float32Array;
} {
  const renderInit = new Float32Array(count * 8); // 32B/particle
  const simInit = new Float32Array(count * 16); // 64B/particle
  const restOnly = new Float32Array(count * 4);
  let s = 0x9e3779b9;
  const rnd = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const S = 0.0145;
  for (let i = 0; i < count; i++) {
    const t = ((i * 0.61803398875 + rnd() * 0.02) % 1) * Math.PI * 2;
    const shell = 0.28 + Math.sqrt(rnd()) * 0.72;
    const hx = 16 * Math.sin(t) ** 3 * shell * S;
    const hy = (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t) + 2.55) * shell * S;
    const pz = 0.5 + (shell - 0.5) * 0.24;

    const rOff = i * 8;
    renderInit[rOff] = 0.5 + hx;
    renderInit[rOff + 1] = 0.5 + hy;
    renderInit[rOff + 2] = pz;
    renderInit[rOff + 3] = 1.0;

    const sOff = i * 16;
    simInit[sOff + 12] = hx;
    simInit[sOff + 13] = hy;
    simInit[sOff + 14] = shell;
    simInit[sOff + 15] = rnd();

    const rtOff = i * 4;
    restOnly[rtOff] = hx;
    restOnly[rtOff + 1] = hy;
    restOnly[rtOff + 2] = shell;
    restOnly[rtOff + 3] = rnd();
  }
  return { renderInit, simInit, restOnly };
}

export class MlsMpmTwin {
  readonly gridDim: number;
  readonly particleCount: number;
  readonly atlasWidth: number;
  readonly atlasHeight: number;
  private emotionalPhase: MpmEmotionalPhase = 'liquid';
  private shatterImpulse = 0;
  private destroyed = false;

  // WebGPU
  private device?: GPUDevice;
  private uniformBuf?: GPUBuffer;
  private renderUniformBuf?: GPUBuffer;
  private quadBuf?: GPUBuffer;
  private renderBuf?: GPUBuffer; // STORAGE | VERTEX (zero vertex storage binding!)
  private simBuf?: GPUBuffer; // STORAGE only
  private gridAtomicBuf?: GPUBuffer;
  private gridVelBuf?: GPUBuffer;
  private clearPipe?: GPUComputePipeline;
  private p2gPipe?: GPUComputePipeline;
  private solvePipe?: GPUComputePipeline;
  private g2pPipe?: GPUComputePipeline;
  private renderPipe?: GPURenderPipeline;
  private computeBg?: GPUBindGroup;
  private renderBg?: GPUBindGroup;

  // WebGL2
  private gl?: WebGL2RenderingContext;
  private glHalfFloat = false;
  private glP2gProg?: WebGLProgram;
  private glSolveProg?: WebGLProgram;
  private glG2pProg?: WebGLProgram;
  private glSplatProg?: WebGLProgram;
  private glQuadVbo?: WebGLBuffer;
  private glRestVbo?: WebGLBuffer;
  private glRenderVbo: WebGLBuffer[] = [];
  private glP2gVao: WebGLVertexArrayObject[] = [];
  private glG2pVao: WebGLVertexArrayObject[] = [];
  private glSplatVao: WebGLVertexArrayObject[] = [];
  private glEmptyVao?: WebGLVertexArrayObject;
  private glTf?: WebGLTransformFeedback;
  private glAtlasTex: WebGLTexture[] = [];
  private glAtlasFbo: WebGLFramebuffer[] = [];
  private glPing = 0;

  private constructor(ctx: MindGraphicsContext) {
    this.gridDim = ctx.budget.mpmGrid;
    this.particleCount = ctx.budget.mpmParticles;
    this.atlasWidth = ctx.budget.mpmAtlasWidth;
    this.atlasHeight = ctx.budget.mpmAtlasHeight;
  }

  static async create(ctx: MindGraphicsContext): Promise<MlsMpmTwin> {
    const twin = new MlsMpmTwin(ctx);
    if (ctx.backend === 'webgpu') await twin.initWebGPU(ctx.device);
    else twin.initWebGL2(ctx.gl, ctx.canBlendHalfFloat);
    return twin;
  }

  setEmotionalPhase(phase: MpmEmotionalPhase) {
    this.emotionalPhase = phase;
    if (phase === 'shatter') this.shatterImpulse = 1.0;
  }

  triggerSupersedesShatter(strength = 1.0) {
    this.emotionalPhase = 'shatter';
    this.shatterImpulse = Math.min(1.5, Math.max(this.shatterImpulse, strength));
  }

  private async initWebGPU(device: GPUDevice) {
    this.device = device;
    const totalCells = this.gridDim * this.gridDim * this.gridDim;
    const { renderInit, simInit } = seedMpmHeartParticles(this.particleCount);

    this.uniformBuf = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.renderUniformBuf = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.renderBuf = device.createBuffer({
      size: renderInit.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    this.simBuf = device.createBuffer({
      size: simInit.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.gridAtomicBuf = device.createBuffer({ size: totalCells * 16, usage: GPUBufferUsage.STORAGE });
    this.gridVelBuf = device.createBuffer({ size: totalCells * 16, usage: GPUBufferUsage.STORAGE });

    const quad = new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]);
    this.quadBuf = device.createBuffer({ size: quad.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(this.quadBuf, 0, quad);
    device.queue.writeBuffer(this.renderBuf, 0, renderInit);
    device.queue.writeBuffer(this.simBuf, 0, simInit);

    const mod = device.createShaderModule({ code: MLS_MPM_COMPUTE_WGSL, label: 'mls-mpm-compute' });
    this.clearPipe = await device.createComputePipelineAsync({ layout: 'auto', compute: { module: mod, entryPoint: 'clearGrid' } });
    this.p2gPipe = await device.createComputePipelineAsync({ layout: 'auto', compute: { module: mod, entryPoint: 'p2gScatter' } });
    this.solvePipe = await device.createComputePipelineAsync({ layout: 'auto', compute: { module: mod, entryPoint: 'gridSolve' } });
    this.g2pPipe = await device.createComputePipelineAsync({ layout: 'auto', compute: { module: mod, entryPoint: 'g2pAdvect' } });

    const rMod = device.createShaderModule({ code: MLS_MPM_RENDER_WGSL, label: 'mls-mpm-render' });
    this.renderPipe = await device.createRenderPipelineAsync({
      layout: 'auto',
      vertex: {
        module: rMod,
        entryPoint: 'vs',
        buffers: [
          { arrayStride: 8, stepMode: 'vertex', attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x2' }] },
          {
            arrayStride: 32,
            stepMode: 'instance',
            attributes: [
              { shaderLocation: 1, offset: 0, format: 'float32x4' },
              { shaderLocation: 2, offset: 16, format: 'float32x4' },
            ],
          },
        ],
      },
      fragment: {
        module: rMod,
        entryPoint: 'fs',
        targets: [
          {
            format: 'rgba16float',
            blend: {
              color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
              alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
            },
          },
        ],
      },
      primitive: { topology: 'triangle-list' },
    });

    this.computeBg = device.createBindGroup({
      layout: this.p2gPipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuf } },
        { binding: 1, resource: { buffer: this.renderBuf } },
        { binding: 2, resource: { buffer: this.simBuf } },
        { binding: 3, resource: { buffer: this.gridAtomicBuf } },
        { binding: 4, resource: { buffer: this.gridVelBuf } },
      ],
    });
    this.renderBg = device.createBindGroup({
      layout: this.renderPipe.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.renderUniformBuf } }],
    });
  }

  private initWebGL2(gl: WebGL2RenderingContext, canBlendHalfFloat: boolean) {
    this.gl = gl;
    this.glHalfFloat = canBlendHalfFloat;

    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) ?? 'MLS-MPM GLSL compile error');
      return sh;
    };
    const link = (vs: string, fs: string, tf?: string[]) => {
      const p = gl.createProgram()!;
      const v = compile(gl.VERTEX_SHADER, vs);
      const f = compile(gl.FRAGMENT_SHADER, fs);
      gl.attachShader(p, v);
      gl.attachShader(p, f);
      if (tf?.length) gl.transformFeedbackVaryings(p, tf, gl.INTERLEAVED_ATTRIBS);
      gl.linkProgram(p);
      gl.deleteShader(v);
      gl.deleteShader(f);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'MLS-MPM GLSL link error');
      return p;
    };

    this.glP2gProg = link(GL_MPM_P2G_VS, GL_MPM_P2G_FS);
    this.glSolveProg = link(GL_FULL_VS, GL_MPM_SOLVE_FS);
    this.glG2pProg = link(GL_MPM_G2P_VS, GL_MPM_DUMMY_FS, ['vNextPosMass', 'vNextVelPhase']);
    this.glSplatProg = link(GL_MPM_SPLAT_VS, GL_MPM_SPLAT_FS);
    this.glTf = gl.createTransformFeedback()!;
    this.glEmptyVao = gl.createVertexArray()!;

    const { renderInit, restOnly } = seedMpmHeartParticles(this.particleCount);
    this.glQuadVbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.glQuadVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);

    this.glRestVbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.glRestVbo);
    gl.bufferData(gl.ARRAY_BUFFER, restOnly, gl.STATIC_DRAW);

    for (let i = 0; i < 2; i++) {
      const rVbo = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, rVbo);
      gl.bufferData(gl.ARRAY_BUFFER, renderInit, gl.DYNAMIC_COPY);
      this.glRenderVbo.push(rVbo);

      // P2G VAO
      const p2gVao = gl.createVertexArray()!;
      gl.bindVertexArray(p2gVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, rVbo);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 32, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 16);
      this.glP2gVao.push(p2gVao);

      // G2P TF VAO
      const g2pVao = gl.createVertexArray()!;
      gl.bindVertexArray(g2pVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, rVbo);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 32, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 16);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.glRestVbo);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 16, 0);
      this.glG2pVao.push(g2pVao);

      // HDR Splat VAO (instanced billboard quad)
      const splatVao = gl.createVertexArray()!;
      gl.bindVertexArray(splatVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.glQuadVbo);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, rVbo);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 0);
      gl.vertexAttribDivisor(1, 1);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16);
      gl.vertexAttribDivisor(2, 1);
      this.glSplatVao.push(splatVao);
    }
    gl.bindVertexArray(null);

    const internalFmt = canBlendHalfFloat ? gl.RGBA16F : gl.RGBA8;
    const type = canBlendHalfFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    for (let i = 0; i < 2; i++) {
      const tex = gl.createTexture()!;
      const fbo = gl.createFramebuffer()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, this.atlasWidth, this.atlasHeight, 0, gl.RGBA, type, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      this.glAtlasTex.push(tex);
      this.glAtlasFbo.push(fbo);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  step(encoder: GPUCommandEncoder | null, dt: number, beat: number, rsbEnergy: number, timeSec: number) {
    if (this.destroyed) return;
    this.shatterImpulse = Math.max(0, this.shatterImpulse * Math.exp(-dt * 1.9));
    if (this.shatterImpulse < 0.02 && this.emotionalPhase === 'shatter') this.emotionalPhase = 'liquid';
    const phaseIdx = this.emotionalPhase === 'shatter' ? 2 : this.emotionalPhase === 'viscoelastic' ? 1 : 0;
    const subDt = Math.min(Math.max(dt, 0.004), 0.028) * 0.5;

    if (this.device && encoder && this.clearPipe && this.p2gPipe && this.solvePipe && this.g2pPipe && this.uniformBuf) {
      const uBuf = new ArrayBuffer(32);
      const u32 = new Uint32Array(uBuf);
      const f32 = new Float32Array(uBuf);
      u32[0] = this.gridDim;
      u32[1] = this.particleCount;
      f32[2] = subDt;
      f32[3] = phaseIdx;
      f32[4] = this.shatterImpulse;
      f32[5] = beat;
      f32[6] = rsbEnergy;
      f32[7] = timeSec;
      this.device.queue.writeBuffer(this.uniformBuf, 0, uBuf);

      const gridGroups = Math.ceil((this.gridDim * this.gridDim * this.gridDim) / 64);
      const partGroups = Math.ceil(this.particleCount / 64);

      for (let sub = 0; sub < 2; sub++) {
        // 4 ordered dispatches inside ONE GPUComputePassEncoder so Dawn & WebKit Metal emit exact UAV barriers.
        const pass = encoder.beginComputePass();
        pass.setBindGroup(0, this.computeBg!);
        pass.setPipeline(this.clearPipe);
        pass.dispatchWorkgroups(gridGroups);
        pass.setPipeline(this.p2gPipe);
        pass.dispatchWorkgroups(partGroups);
        pass.setPipeline(this.solvePipe);
        pass.dispatchWorkgroups(gridGroups);
        pass.setPipeline(this.g2pPipe);
        pass.dispatchWorkgroups(partGroups);
        pass.end();
      }
      return;
    }

    if (this.gl && this.glP2gProg && this.glSolveProg && this.glG2pProg && this.glHalfFloat) {
      const gl = this.gl;
      const srcIdx = this.glPing;
      const dstIdx = 1 - this.glPing;

      // Pass 1: P2G scatter via gl.POINTS hardware ROP additive blending into 384x288 RGBA16F atlas[0]
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.glAtlasFbo[0]);
      gl.viewport(0, 0, this.atlasWidth, this.atlasHeight);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(this.glP2gProg);
      gl.bindVertexArray(this.glP2gVao[srcIdx]);
      gl.drawArraysInstanced(gl.POINTS, 0, this.particleCount, 8);
      gl.disable(gl.BLEND);

      // Pass 2: Grid Solve fullscreen over 384x288 into atlas[1]
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.glAtlasFbo[1]);
      gl.useProgram(this.glSolveProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.glAtlasTex[0]);
      gl.uniform1i(gl.getUniformLocation(this.glSolveProg, 'uGridRaw'), 0);
      gl.uniform4f(gl.getUniformLocation(this.glSolveProg, 'uMpm'), subDt * 2.0, phaseIdx, this.shatterImpulse, rsbEnergy);
      gl.bindVertexArray(this.glEmptyVao!);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // Pass 3: G2P Advect via Transform Feedback into renderVbo[dstIdx]
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.useProgram(this.glG2pProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.glAtlasTex[1]);
      gl.uniform1i(gl.getUniformLocation(this.glG2pProg, 'uGridVel'), 0);
      gl.uniform4f(gl.getUniformLocation(this.glG2pProg, 'uMpm'), subDt * 2.0, phaseIdx, this.shatterImpulse, rsbEnergy);
      gl.bindVertexArray(this.glG2pVao[srcIdx]);
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, this.glTf!);
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, this.glRenderVbo[dstIdx]);
      gl.enable(gl.RASTERIZER_DISCARD);
      gl.beginTransformFeedback(gl.POINTS);
      gl.drawArrays(gl.POINTS, 0, this.particleCount);
      gl.endTransformFeedback();
      gl.disable(gl.RASTERIZER_DISCARD);
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
      gl.bindVertexArray(null);

      this.glPing = dstIdx;
    }
  }

  drawWebGPU(pass: GPURenderPassEncoder, resX: number, resY: number, cx: number, cy: number, unitPx: number, dpr: number, gain: number, rsbEnergy: number) {
    if (!this.device || !this.renderPipe || !this.renderUniformBuf || !this.renderBg || !this.quadBuf || !this.renderBuf) return;
    this.device.queue.writeBuffer(this.renderUniformBuf, 0, new Float32Array([resX, resY, cx * dpr, cy * dpr, unitPx * dpr, dpr, gain, rsbEnergy]));
    pass.setPipeline(this.renderPipe);
    pass.setBindGroup(0, this.renderBg);
    pass.setVertexBuffer(0, this.quadBuf);
    pass.setVertexBuffer(1, this.renderBuf);
    pass.draw(6, this.particleCount);
  }

  drawWebGL2(resX: number, resY: number, cx: number, cy: number, unitPx: number, dpr: number, gain: number, rsbEnergy: number) {
    if (!this.gl || !this.glSplatProg || !this.glHalfFloat) return;
    const gl = this.gl;
    gl.useProgram(this.glSplatProg);
    gl.uniform4f(gl.getUniformLocation(this.glSplatProg, 'uView'), resX, resY, cx * dpr, cy * dpr);
    gl.uniform4f(gl.getUniformLocation(this.glSplatProg, 'uScale'), unitPx * dpr, dpr, gain, rsbEnergy);
    gl.bindVertexArray(this.glSplatVao[this.glPing]);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.particleCount);
    gl.bindVertexArray(null);
  }

  destroy() {
    this.destroyed = true;
    this.uniformBuf?.destroy();
    this.renderUniformBuf?.destroy();
    this.quadBuf?.destroy();
    this.renderBuf?.destroy();
    this.simBuf?.destroy();
    this.gridAtomicBuf?.destroy();
    this.gridVelBuf?.destroy();
    if (this.gl) {
      const gl = this.gl;
      if (this.glP2gProg) gl.deleteProgram(this.glP2gProg);
      if (this.glSolveProg) gl.deleteProgram(this.glSolveProg);
      if (this.glG2pProg) gl.deleteProgram(this.glG2pProg);
      if (this.glSplatProg) gl.deleteProgram(this.glSplatProg);
      if (this.glQuadVbo) gl.deleteBuffer(this.glQuadVbo);
      if (this.glRestVbo) gl.deleteBuffer(this.glRestVbo);
      this.glRenderVbo.forEach(b => gl.deleteBuffer(b));
      this.glP2gVao.forEach(v => gl.deleteVertexArray(v));
      this.glG2pVao.forEach(v => gl.deleteVertexArray(v));
      this.glSplatVao.forEach(v => gl.deleteVertexArray(v));
      if (this.glEmptyVao) gl.deleteVertexArray(this.glEmptyVao);
      if (this.glTf) gl.deleteTransformFeedback(this.glTf);
      this.glAtlasTex.forEach(t => gl.deleteTexture(t));
      this.glAtlasFbo.forEach(f => gl.deleteFramebuffer(f));
    }
  }
}
