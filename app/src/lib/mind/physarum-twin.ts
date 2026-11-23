// #5 Physarum Slime-Mold Causal Mycelium — Cross-Browser WebGPU + WebGL2 Twin.
// WebGPU path: Zero Tier-2 storage textures. Uses 1D atomic<u32> deposit scatter
// + single-instruction atomicExchange resolve into write-only rgba16float ping-pong textures.
// WebGL2 path: Transform Feedback agent step + hardware ROP additive gl.POINTS scatter
// into RGBA16F FBO + 3x3 diffuse/decay pass. Supports live Counterfactual edge starvation!

import type { MindGraphicsContext } from './graphics-tier';

export type CausalEdgeSpec = {
  id: string;
  ax: number; // normalized [0..1]
  ay: number;
  bx: number;
  by: number;
  weight: number; // FSRS-6 retrievability weight [0..1]
  active: boolean; // Counterfactual toggle: false = starve downstream veins!
};

const MAX_EDGES = 64;

export const PHYSARUM_STEP_WGSL = /* wgsl */ `
struct SimUniforms {
  texSize: vec2<u32>,
  agentCount: u32,
  edgeCount: u32,
  senseDist: f32,
  senseAngle: f32,
  turnSpeed: f32,
  dt: f32,
  globalDecay: f32,
  starvedDecay: f32,
  rsbEnergy: f32,
  pad0: f32,
};

struct Agent {
  pos: vec2<f32>,
  angle: f32,
  edgeId: u32,
};

struct EdgeRail {
  a: vec2<f32>,
  b: vec2<f32>,
  weight: f32,
  active: f32,
  pad0: vec2<f32>,
};

@group(0) @binding(0) var<uniform> u: SimUniforms;
@group(0) @binding(1) var<storage, read_write> agents: array<Agent>;
@group(0) @binding(2) var trailRead: texture_2d<f32>;
@group(0) @binding(3) var linearSampler: sampler;
@group(0) @binding(4) var<storage, read_write> depositGrid: array<atomic<u32>>;
@group(0) @binding(5) var<storage, read> edges: array<EdgeRail>;

fn hash11(n: f32) -> f32 {
  return fract(sin(n * 127.1 + 311.7) * 43758.5453123);
}

@compute @workgroup_size(64)
fn stepAgents(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= u.agentCount) { return; }

  var a = agents[i];
  let dims = vec2<f32>(u.texSize);
  let eIdx = min(a.edgeId, max(1u, u.edgeCount) - 1u);
  let edge = edges[eIdx];
  let activeWeight = edge.active * clamp(edge.weight, 0.08, 1.0);

  let dirF = vec2<f32>(cos(a.angle), sin(a.angle));
  let dirL = vec2<f32>(cos(a.angle + u.senseAngle), sin(a.angle + u.senseAngle));
  let dirR = vec2<f32>(cos(a.angle - u.senseAngle), sin(a.angle - u.senseAngle));

  let sDist = u.senseDist * (1.0 + 0.35 * u.rsbEnergy);
  let wF = textureSampleLevel(trailRead, linearSampler, (a.pos + dirF * sDist) / dims, 0.0).r;
  let wL = textureSampleLevel(trailRead, linearSampler, (a.pos + dirL * sDist) / dims, 0.0).r;
  let wR = textureSampleLevel(trailRead, linearSampler, (a.pos + dirR * sDist) / dims, 0.0).r;

  let rnd = hash11(f32(i) + u.dt * 91.3 + a.pos.x * 0.13);
  if (wF > wL && wF > wR) {
    a.angle += (rnd - 0.5) * 0.08;
  } else if (wL > wR) {
    a.angle += u.turnSpeed * u.dt;
  } else if (wR > wL) {
    a.angle -= u.turnSpeed * u.dt;
  } else {
    a.angle += (rnd - 0.5) * u.turnSpeed * 0.55 * u.dt;
  }

  // Gentle chemotactic vector guide along the causal Strata bridge (a <-> b) so veins connect memories organically.
  if (u.edgeCount > 0u && activeWeight > 0.01) {
    let targetUv = mix(edge.a, edge.b, step(0.5, fract(f32(i) * 0.6180339 + rnd * 0.02)));
    let targetPx = targetUv * dims;
    let toTarget = targetPx - a.pos;
    if (dot(toTarget, toTarget) > 9.0) {
      let desired = atan2(toTarget.y, toTarget.x);
      var diff = desired - a.angle;
      if (diff > 3.14159265) { diff -= 6.2831853; }
      if (diff < -3.14159265) { diff += 6.2831853; }
      a.angle += clamp(diff, -0.35, 0.35) * 2.2 * u.dt * (0.4 + 0.6 * activeWeight);
    }
  }

  let speed = mix(34.0, 74.0, activeWeight) * (1.0 + 0.5 * u.rsbEnergy);
  let stepVec = vec2<f32>(cos(a.angle), sin(a.angle)) * (speed * u.dt);
  a.pos = fract((a.pos + stepVec + dims) / dims) * dims;
  agents[i] = a;

  // Starve counterfactual-disabled downstream edges immediately: zero deposit when inactive!
  if (activeWeight > 0.01) {
    let px = clamp(u32(a.pos.x), 0u, u.texSize.x - 1u);
    let py = clamp(u32(a.pos.y), 0u, u.texSize.y - 1u);
    let flatIdx = py * u.texSize.x + px;
    atomicAdd(&depositGrid[flatIdx], u32(activeWeight * 1024.0));
  }
}
`;

export const PHYSARUM_RESOLVE_WGSL = /* wgsl */ `
struct SimUniforms {
  texSize: vec2<u32>,
  agentCount: u32,
  edgeCount: u32,
  senseDist: f32,
  senseAngle: f32,
  turnSpeed: f32,
  dt: f32,
  globalDecay: f32,
  starvedDecay: f32,
  rsbEnergy: f32,
  pad0: f32,
};

@group(0) @binding(0) var<uniform> u: SimUniforms;
@group(0) @binding(1) var trailRead: texture_2d<f32>;
@group(0) @binding(2) var linearSampler: sampler;
@group(0) @binding(3) var<storage, read_write> depositGrid: array<atomic<u32>>;
@group(1) @binding(0) var trailWrite: texture_storage_2d<rgba16float, write>; // Core baseline write-only!

@compute @workgroup_size(8, 8)
fn diffuseAndResolve(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= u.texSize.x || gid.y >= u.texSize.y) { return; }

  let flatIdx = gid.y * u.texSize.x + gid.x;
  let rawDeposit = f32(atomicExchange(&depositGrid[flatIdx], 0u)) * (1.0 / 1024.0);

  let uv = (vec2<f32>(gid.xy) + 0.5) / vec2<f32>(u.texSize);
  let texel = 1.0 / vec2<f32>(u.texSize);

  var sum = textureSampleLevel(trailRead, linearSampler, uv, 0.0) * 0.36;
  sum += textureSampleLevel(trailRead, linearSampler, uv + vec2<f32>(texel.x, 0.0), 0.0) * 0.16;
  sum += textureSampleLevel(trailRead, linearSampler, uv - vec2<f32>(texel.x, 0.0), 0.0) * 0.16;
  sum += textureSampleLevel(trailRead, linearSampler, uv + vec2<f32>(0.0, texel.y), 0.0) * 0.16;
  sum += textureSampleLevel(trailRead, linearSampler, uv - vec2<f32>(0.0, texel.y), 0.0) * 0.16;

  // Higher decay when no agent nourished this region (counterfactual starvation).
  let decay = select(u.starvedDecay, u.globalDecay, rawDeposit > 0.002);
  let outVal = clamp((sum.r + rawDeposit * 0.45) * decay, 0.0, 6.0);
  let glow = pow(min(outVal, 2.0), 1.15);
  let veinColor = vec4<f32>(
    outVal,
    glow * mix(0.66, 0.88, clamp(outVal * 0.5, 0.0, 1.0)),
    glow * mix(1.05, 0.55, u.rsbEnergy),
    clamp(outVal, 0.0, 1.0)
  );
  textureStore(trailWrite, vec2<i32>(gid.xy), veinColor);
}
`;

const GL_PHYSARUM_TF_VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 aAgent; // x_norm, y_norm, angle, edgeSlot
uniform sampler2D uTrailRead;
uniform vec4 uEdges[64]; // ax, ay, bx, by
uniform vec4 uEdgeMeta[64]; // weight, active, 0, 0
uniform vec4 uParams; // texSize, senseDistUv, senseAngle, turnSpeed
uniform vec4 uParams2; // dt, rsbEnergy, edgeCount, agentCount
out vec4 vNext;
out float vDeposit;
float hash11(float n){ return fract(sin(n*127.1+311.7)*43758.5453123); }
void main(){
  int eIdx = clamp(int(aAgent.w), 0, max(0, int(uParams2.z) - 1));
  vec4 edge = uEdges[eIdx];
  vec4 meta = uEdgeMeta[eIdx];
  float activeW = meta.y * clamp(meta.x, 0.08, 1.0);
  float ang = aAgent.z;
  float sd = uParams.y * (1.0 + 0.35 * uParams2.y);
  vec2 dF = vec2(cos(ang), sin(ang));
  vec2 dL = vec2(cos(ang + uParams.z), sin(ang + uParams.z));
  vec2 dR = vec2(cos(ang - uParams.z), sin(ang - uParams.z));
  float wF = texture(uTrailRead, fract(aAgent.xy + dF * sd)).r;
  float wL = texture(uTrailRead, fract(aAgent.xy + dL * sd)).r;
  float wR = texture(uTrailRead, fract(aAgent.xy + dR * sd)).r;
  float rnd = hash11(float(gl_VertexID) + uParams2.x * 73.1 + aAgent.x * 19.0);
  if (wF > wL && wF > wR) ang += (rnd - 0.5) * 0.08;
  else if (wL > wR) ang += uParams.w * uParams2.x;
  else if (wR > wL) ang -= uParams.w * uParams2.x;
  else ang += (rnd - 0.5) * uParams.w * 0.55 * uParams2.x;

  if (uParams2.z > 0.5 && activeW > 0.01) {
    vec2 tgt = mix(edge.xy, edge.zw, step(0.5, fract(float(gl_VertexID) * 0.6180339)));
    vec2 diffV = tgt - aAgent.xy;
    if (dot(diffV, diffV) > 0.0001) {
      float desired = atan(diffV.y, diffV.x);
      float diff = mod(desired - ang + 3.14159265, 6.2831853) - 3.14159265;
      ang += clamp(diff, -0.35, 0.35) * 2.2 * uParams2.x * (0.4 + 0.6 * activeW);
    }
  }
  float spd = mix(0.066, 0.145, activeW) * (1.0 + 0.5 * uParams2.y);
  vec2 pos = fract(aAgent.xy + vec2(cos(ang), sin(ang)) * (spd * uParams2.x));
  vNext = vec4(pos, ang, aAgent.w);
  vDeposit = activeW;
}
`;

const GL_DUMMY_FS = `#version 300 es
precision highp float;
out vec4 o;
void main(){ o = vec4(0.0); }
`;

const GL_PHYSARUM_SCATTER_VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 aAgent;
uniform vec4 uEdgeMeta[64];
uniform float uEdgeCount;
out float vW;
void main(){
  int eIdx = clamp(int(aAgent.w), 0, max(0, int(uEdgeCount) - 1));
  vW = uEdgeMeta[eIdx].y * clamp(uEdgeMeta[eIdx].x, 0.08, 1.0);
  gl_PointSize = 1.0;
  gl_Position = vec4(aAgent.xy * 2.0 - 1.0, 0.0, 1.0);
}
`;

const GL_PHYSARUM_SCATTER_FS = `#version 300 es
precision highp float;
in float vW;
out vec4 fragColor;
void main(){
  if (vW <= 0.01) discard;
  fragColor = vec4(vW * 0.55, 0.0, 0.0, 0.0);
}
`;

const GL_PHYSARUM_RESOLVE_VS = `#version 300 es
precision highp float;
out vec2 uv;
void main(){
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2.0 - 1.0;
  gl_Position = vec4(p, 0.0, 1.0);
  uv = p * 0.5 + 0.5;
}
`;

const GL_PHYSARUM_RESOLVE_FS = `#version 300 es
precision highp float;
uniform sampler2D uTrailRead;
uniform sampler2D uDeposit;
uniform vec4 uResolve; // texel, decay, starvedDecay, rsbEnergy
in vec2 uv;
out vec4 fragColor;
void main(){
  float dep = texture(uDeposit, uv).r;
  float tx = uResolve.x;
  vec4 sum = texture(uTrailRead, uv) * 0.36
    + texture(uTrailRead, uv + vec2(tx, 0.0)) * 0.16
    + texture(uTrailRead, uv - vec2(tx, 0.0)) * 0.16
    + texture(uTrailRead, uv + vec2(0.0, tx)) * 0.16
    + texture(uTrailRead, uv - vec2(0.0, tx)) * 0.16;
  float dec = dep > 0.002 ? uResolve.y : uResolve.z;
  float v = clamp((sum.r + dep * 0.45) * dec, 0.0, 6.0);
  float glow = pow(min(v, 2.0), 1.15);
  fragColor = vec4(v, glow * mix(0.66, 0.88, clamp(v * 0.5, 0.0, 1.0)), glow * mix(1.05, 0.55, uResolve.w), clamp(v, 0.0, 1.0));
}
`;

function createInitialAgents(count: number, texSize: number, normalized = false): Float32Array {
  const out = new Float32Array(count * 4);
  const viewU32 = new Uint32Array(out.buffer);
  let s = 0x51a7beef;
  const rnd = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    const o = i * 4;
    const scale = normalized ? 1.0 : texSize;
    out[o] = rnd() * scale;
    out[o + 1] = rnd() * scale;
    out[o + 2] = rnd() * Math.PI * 2;
    if (normalized) out[o + 3] = i % MAX_EDGES;
    else viewU32[o + 3] = i % MAX_EDGES;
  }
  return out;
}

export class PhysarumTwin {
  readonly size: number;
  readonly agentCount: number;
  private edgeCount = 0;
  private edgeData = new Float32Array(MAX_EDGES * 8);
  private destroyed = false;

  // WebGPU resources
  private device?: GPUDevice;
  private uniformBuf?: GPUBuffer;
  private agentBuf?: GPUBuffer;
  private depositBuf?: GPUBuffer;
  private edgeBuf?: GPUBuffer;
  private texA?: GPUTexture;
  private texB?: GPUTexture;
  private sampler?: GPUSampler;
  private stepPipe?: GPUComputePipeline;
  private resolvePipe?: GPUComputePipeline;
  private ping = 0;
  private stepBgA?: GPUBindGroup;
  private stepBgB?: GPUBindGroup;
  private resolveReadBgA?: GPUBindGroup;
  private resolveReadBgB?: GPUBindGroup;
  private resolveWriteBgA?: GPUBindGroup;
  private resolveWriteBgB?: GPUBindGroup;

  // WebGL2 resources
  private gl?: WebGL2RenderingContext;
  private tfProgram?: WebGLProgram;
  private scatterProgram?: WebGLProgram;
  private resolveProgram?: WebGLProgram;
  private tfVaos: WebGLVertexArrayObject[] = [];
  private tfBuffers: WebGLBuffer[] = [];
  private tfObj?: WebGLTransformFeedback;
  private trailTex: WebGLTexture[] = [];
  private trailFbo: WebGLFramebuffer[] = [];
  private depositTex?: WebGLTexture;
  private depositFbo?: WebGLFramebuffer;
  private emptyVao?: WebGLVertexArrayObject;
  private glEdgesUniform = new Float32Array(MAX_EDGES * 4);
  private glEdgeMetaUniform = new Float32Array(MAX_EDGES * 4);
  private glHalfFloatSupported = false;

  private constructor(size: number, agentCount: number) {
    this.size = size;
    this.agentCount = agentCount;
    // Seed 1 default balanced causal rail so idle sky still shows subtle living filaments.
    this.setEdges([{ id: 'heart-idle', ax: 0.32, ay: 0.48, bx: 0.56, by: 0.52, weight: 0.35, active: true }]);
  }

  static async create(ctx: MindGraphicsContext): Promise<PhysarumTwin> {
    const twin = new PhysarumTwin(ctx.budget.physarumSize, ctx.budget.physarumAgents);
    if (ctx.backend === 'webgpu') {
      await twin.initWebGPU(ctx.device);
    } else {
      twin.initWebGL2(ctx.gl, ctx.canBlendHalfFloat);
    }
    return twin;
  }

  private async initWebGPU(device: GPUDevice) {
    this.device = device;
    const nPix = this.size * this.size;
    this.uniformBuf = device.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.agentBuf = device.createBuffer({ size: this.agentCount * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    this.depositBuf = device.createBuffer({ size: nPix * 4, usage: GPUBufferUsage.STORAGE });
    this.edgeBuf = device.createBuffer({ size: this.edgeData.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });

    device.queue.writeBuffer(this.agentBuf, 0, createInitialAgents(this.agentCount, this.size, false));
    device.queue.writeBuffer(this.edgeBuf, 0, this.edgeData);

    // Core baseline ping-pong: TEXTURE_BINDING | STORAGE_BINDING ONLY (never mix RENDER_ATTACHMENT!).
    const texUsage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING;
    this.texA = device.createTexture({ size: [this.size, this.size], format: 'rgba16float', usage: texUsage });
    this.texB = device.createTexture({ size: [this.size, this.size], format: 'rgba16float', usage: texUsage });
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat' });

    const stepMod = device.createShaderModule({ code: PHYSARUM_STEP_WGSL, label: 'physarum-step' });
    const resMod = device.createShaderModule({ code: PHYSARUM_RESOLVE_WGSL, label: 'physarum-resolve' });
    this.stepPipe = await device.createComputePipelineAsync({ layout: 'auto', compute: { module: stepMod, entryPoint: 'stepAgents' } });
    this.resolvePipe = await device.createComputePipelineAsync({ layout: 'auto', compute: { module: resMod, entryPoint: 'diffuseAndResolve' } });

    const viewA = this.texA.createView();
    const viewB = this.texB.createView();
    const U = { buffer: this.uniformBuf };
    const A = { buffer: this.agentBuf };
    const D = { buffer: this.depositBuf };
    const E = { buffer: this.edgeBuf };

    this.stepBgA = device.createBindGroup({
      layout: this.stepPipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: U },
        { binding: 1, resource: A },
        { binding: 2, resource: viewA },
        { binding: 3, resource: this.sampler },
        { binding: 4, resource: D },
        { binding: 5, resource: E },
      ],
    });
    this.stepBgB = device.createBindGroup({
      layout: this.stepPipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: U },
        { binding: 1, resource: A },
        { binding: 2, resource: viewB },
        { binding: 3, resource: this.sampler },
        { binding: 4, resource: D },
        { binding: 5, resource: E },
      ],
    });

    this.resolveReadBgA = device.createBindGroup({
      layout: this.resolvePipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: U },
        { binding: 1, resource: viewA },
        { binding: 2, resource: this.sampler },
        { binding: 3, resource: D },
      ],
    });
    this.resolveReadBgB = device.createBindGroup({
      layout: this.resolvePipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: U },
        { binding: 1, resource: viewB },
        { binding: 2, resource: this.sampler },
        { binding: 3, resource: D },
      ],
    });
    this.resolveWriteBgA = device.createBindGroup({
      layout: this.resolvePipe.getBindGroupLayout(1),
      entries: [{ binding: 0, resource: viewA }],
    });
    this.resolveWriteBgB = device.createBindGroup({
      layout: this.resolvePipe.getBindGroupLayout(1),
      entries: [{ binding: 0, resource: viewB }],
    });
  }

  private initWebGL2(gl: WebGL2RenderingContext, canBlendHalfFloat: boolean) {
    this.gl = gl;
    this.glHalfFloatSupported = canBlendHalfFloat;

    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) ?? 'Physarum GLSL compile error');
      return sh;
    };
    const link = (vs: string, fs: string, tfVaryings?: string[]) => {
      const p = gl.createProgram()!;
      const v = compile(gl.VERTEX_SHADER, vs);
      const f = compile(gl.FRAGMENT_SHADER, fs);
      gl.attachShader(p, v);
      gl.attachShader(p, f);
      if (tfVaryings?.length) gl.transformFeedbackVaryings(p, tfVaryings, gl.INTERLEAVED_ATTRIBS);
      gl.linkProgram(p);
      gl.deleteShader(v);
      gl.deleteShader(f);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'Physarum GLSL link error');
      return p;
    };

    this.tfProgram = link(GL_PHYSARUM_TF_VS, GL_DUMMY_FS, ['vNext']);
    this.scatterProgram = link(GL_PHYSARUM_SCATTER_VS, GL_PHYSARUM_SCATTER_FS);
    this.resolveProgram = link(GL_PHYSARUM_RESOLVE_VS, GL_PHYSARUM_RESOLVE_FS);
    this.tfObj = gl.createTransformFeedback()!;
    this.emptyVao = gl.createVertexArray()!;

    const seed = createInitialAgents(this.agentCount, this.size, true);
    for (let i = 0; i < 2; i++) {
      const vao = gl.createVertexArray()!;
      const vbo = gl.createBuffer()!;
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, seed, gl.DYNAMIC_COPY);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
      gl.bindVertexArray(null);
      this.tfVaos.push(vao);
      this.tfBuffers.push(vbo);
    }

    const internalFmt = canBlendHalfFloat ? gl.RGBA16F : gl.RGBA8;
    const type = canBlendHalfFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    const mkTarget = (wrap: number) => {
      const tex = gl.createTexture()!;
      const fbo = gl.createFramebuffer()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, this.size, this.size, 0, gl.RGBA, type, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return { tex, fbo };
    };

    for (let i = 0; i < 2; i++) {
      const t = mkTarget(gl.REPEAT);
      this.trailTex.push(t.tex);
      this.trailFbo.push(t.fbo);
    }
    const dep = mkTarget(gl.CLAMP_TO_EDGE);
    this.depositTex = dep.tex;
    this.depositFbo = dep.fbo;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Sync live Strata causal edges (including Counterfactual active/starved flags) into GPU storage. */
  setEdges(edges: CausalEdgeSpec[]) {
    const count = Math.min(MAX_EDGES, Math.max(1, edges.length));
    this.edgeCount = count;
    this.edgeData.fill(0);
    this.glEdgesUniform.fill(0);
    this.glEdgeMetaUniform.fill(0);

    for (let i = 0; i < count; i++) {
      const e = edges[i] ?? edges[0];
      const o = i * 8;
      this.edgeData[o] = e.ax;
      this.edgeData[o + 1] = e.ay;
      this.edgeData[o + 2] = e.bx;
      this.edgeData[o + 3] = e.by;
      this.edgeData[o + 4] = e.weight;
      this.edgeData[o + 5] = e.active ? 1.0 : 0.0;

      const g = i * 4;
      this.glEdgesUniform[g] = e.ax;
      this.glEdgesUniform[g + 1] = e.ay;
      this.glEdgesUniform[g + 2] = e.bx;
      this.glEdgesUniform[g + 3] = e.by;
      this.glEdgeMetaUniform[g] = e.weight;
      this.glEdgeMetaUniform[g + 1] = e.active ? 1.0 : 0.0;
    }

    if (this.device && this.edgeBuf) {
      this.device.queue.writeBuffer(this.edgeBuf, 0, this.edgeData);
    }
  }

  step(encoder: GPUCommandEncoder | null, dt: number, rsbEnergy: number, counterfactualMode: boolean) {
    if (this.destroyed) return;
    const clampedDt = Math.min(Math.max(dt, 0.004), 0.033);
    const starvedDecay = counterfactualMode ? 0.82 : 0.90;

    if (this.device && encoder && this.stepPipe && this.resolvePipe && this.uniformBuf) {
      const uBuf = new ArrayBuffer(48);
      const u32 = new Uint32Array(uBuf);
      const f32 = new Float32Array(uBuf);
      u32[0] = this.size;
      u32[1] = this.size;
      u32[2] = this.agentCount;
      u32[3] = this.edgeCount;
      f32[4] = 9.0; // senseDist px
      f32[5] = 0.52; // ~30 deg sensor angle
      f32[6] = 2.6; // turnSpeed rad/s
      f32[7] = clampedDt;
      f32[8] = 0.96; // active vein decay
      f32[9] = starvedDecay; // counterfactual starved decay
      f32[10] = rsbEnergy;
      f32[11] = 0;
      this.device.queue.writeBuffer(this.uniformBuf, 0, uBuf);

      const pass = encoder.beginComputePass();
      pass.setPipeline(this.stepPipe);
      pass.setBindGroup(0, this.ping === 0 ? this.stepBgA! : this.stepBgB!);
      pass.dispatchWorkgroups(Math.ceil(this.agentCount / 64));

      pass.setPipeline(this.resolvePipe);
      pass.setBindGroup(0, this.ping === 0 ? this.resolveReadBgA! : this.resolveReadBgB!);
      pass.setBindGroup(1, this.ping === 0 ? this.resolveWriteBgB! : this.resolveWriteBgA!);
      pass.dispatchWorkgroups(Math.ceil(this.size / 8), Math.ceil(this.size / 8));
      pass.end();

      this.ping = 1 - this.ping;
      return;
    }

    if (this.gl && this.tfProgram && this.scatterProgram && this.resolveProgram && this.glHalfFloatSupported) {
      const gl = this.gl;
      const srcIdx = this.ping;
      const dstIdx = 1 - this.ping;

      // 1. Agent advection via Transform Feedback (zero rasterization)
      gl.useProgram(this.tfProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.trailTex[srcIdx]);
      gl.uniform1i(gl.getUniformLocation(this.tfProgram, 'uTrailRead'), 0);
      gl.uniform4fv(gl.getUniformLocation(this.tfProgram, 'uEdges[0]'), this.glEdgesUniform);
      gl.uniform4fv(gl.getUniformLocation(this.tfProgram, 'uEdgeMeta[0]'), this.glEdgeMetaUniform);
      gl.uniform4f(gl.getUniformLocation(this.tfProgram, 'uParams'), this.size, 9.0 / this.size, 0.52, 2.6);
      gl.uniform4f(gl.getUniformLocation(this.tfProgram, 'uParams2'), clampedDt, rsbEnergy, this.edgeCount, this.agentCount);

      gl.bindVertexArray(this.tfVaos[srcIdx]);
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, this.tfObj!);
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, this.tfBuffers[dstIdx]);
      gl.enable(gl.RASTERIZER_DISCARD);
      gl.beginTransformFeedback(gl.POINTS);
      gl.drawArrays(gl.POINTS, 0, this.agentCount);
      gl.endTransformFeedback();
      gl.disable(gl.RASTERIZER_DISCARD);
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);

      // 2. Scatter pheromone energy into depositFbo via hardware ROP additive gl.POINTS
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.depositFbo!);
      gl.viewport(0, 0, this.size, this.size);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(this.scatterProgram);
      gl.uniform4fv(gl.getUniformLocation(this.scatterProgram, 'uEdgeMeta[0]'), this.glEdgeMetaUniform);
      gl.uniform1f(gl.getUniformLocation(this.scatterProgram, 'uEdgeCount'), this.edgeCount);
      gl.bindVertexArray(this.tfVaos[dstIdx]);
      gl.drawArrays(gl.POINTS, 0, this.agentCount);
      gl.disable(gl.BLEND);

      // 3. Diffuse 3x3 + decay into trailFbo[dstIdx]
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.trailFbo[dstIdx]);
      gl.useProgram(this.resolveProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.trailTex[srcIdx]);
      gl.uniform1i(gl.getUniformLocation(this.resolveProgram, 'uTrailRead'), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.depositTex!);
      gl.uniform1i(gl.getUniformLocation(this.resolveProgram, 'uDeposit'), 1);
      gl.uniform4f(gl.getUniformLocation(this.resolveProgram, 'uResolve'), 1.0 / this.size, 0.96, starvedDecay, rsbEnergy);
      gl.bindVertexArray(this.emptyVao!);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindVertexArray(null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.ping = dstIdx;
    }
  }

  currentWebGPUTrailView(): GPUTextureView | null {
    const tex = this.ping === 0 ? this.texA : this.texB;
    return tex ? tex.createView() : null;
  }

  webGpuTrailViews(): [GPUTextureView, GPUTextureView] | null {
    return this.texA && this.texB ? [this.texA.createView(), this.texB.createView()] : null;
  }

  currentPing(): number {
    return this.ping;
  }

  currentWebGLTrailTexture(): WebGLTexture | null {
    return this.trailTex[this.ping] ?? null;
  }

  destroy() {
    this.destroyed = true;
    this.uniformBuf?.destroy();
    this.agentBuf?.destroy();
    this.depositBuf?.destroy();
    this.edgeBuf?.destroy();
    this.texA?.destroy();
    this.texB?.destroy();
    if (this.gl) {
      const gl = this.gl;
      if (this.tfProgram) gl.deleteProgram(this.tfProgram);
      if (this.scatterProgram) gl.deleteProgram(this.scatterProgram);
      if (this.resolveProgram) gl.deleteProgram(this.resolveProgram);
      this.tfVaos.forEach(v => gl.deleteVertexArray(v));
      this.tfBuffers.forEach(b => gl.deleteBuffer(b));
      if (this.emptyVao) gl.deleteVertexArray(this.emptyVao);
      if (this.tfObj) gl.deleteTransformFeedback(this.tfObj);
      this.trailTex.forEach(t => gl.deleteTexture(t));
      this.trailFbo.forEach(f => gl.deleteFramebuffer(f));
      if (this.depositTex) gl.deleteTexture(this.depositTex);
      if (this.depositFbo) gl.deleteFramebuffer(this.depositFbo);
    }
  }
}
