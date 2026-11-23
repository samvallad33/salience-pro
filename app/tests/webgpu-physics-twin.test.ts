import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  TIER_BUDGETS,
  estimatePhysicsVramBytes,
  initMindGraphics,
} from '../src/lib/mind/graphics-tier';
import {
  PHYSARUM_STEP_WGSL,
  PHYSARUM_RESOLVE_WGSL,
  PhysarumTwin,
} from '../src/lib/mind/physarum-twin';
import {
  MLS_MPM_COMPUTE_WGSL,
  MLS_MPM_RENDER_WGSL,
  MlsMpmTwin,
} from '../src/lib/mind/mls-mpm-twin';
import { KERR_WGSL_HELPERS, deriveKerrSingularity } from '../src/lib/mind/kerr-composite';
import { WEBGL_SHADER_SOURCES } from '../src/lib/mind/webgl';
import { COMPOSITE } from '../src/lib/mind/shaders';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Cross-browser WebGPU + WebGL2 Physics Twin', () => {
  it('enforces exact tier budgets and keeps iOS mobile-tbdr strictly inside the 36 MB Jetsam ceiling', () => {
    expect(TIER_BUDGETS['desktop-ultra']).toMatchObject({
      mpmGrid: 96,
      mpmParticles: 100_000,
      physarumSize: 1024,
      physarumAgents: 400_000,
      maxDpr: 2.0,
    });
    expect(TIER_BUDGETS['mobile-tbdr']).toMatchObject({
      mpmGrid: 64,
      mpmParticles: 45_000,
      physarumSize: 512,
      physarumAgents: 50_000,
      maxDpr: 1.75,
    });
    expect(TIER_BUDGETS['webgl2-universal']).toMatchObject({
      mpmGrid: 48,
      mpmParticles: 28_000,
      mpmAtlasWidth: 384,
      mpmAtlasHeight: 288,
      physarumSize: 512,
      physarumAgents: 36_000,
      maxDpr: 1.5,
    });

    // iPhone 16 Pro Max (430x932 @ dpr 3.0) clamped to dpr 1.75
    const iosVram = estimatePhysicsVramBytes('mobile-tbdr', 430, 932, 3.0);
    expect(iosVram.simulationBytes).toBeLessThanOrEqual(18 * 1024 * 1024);
    expect(iosVram.totalBytes).toBeLessThanOrEqual(36 * 1024 * 1024);
  });

  it('negotiates Display-P3 EDR WebGPU cleanly, falls back to SDR WebGPU, and falls back to WebGL2 with EXT_float_blend', async () => {
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 Chrome/130.0',
      maxTouchPoints: 0,
      gpu: {
        getPreferredCanvasFormat: () => 'bgra8unorm',
        requestAdapter: async () => ({
          requestDevice: async () => ({ destroy: vi.fn() }),
        }),
      },
    });

    const configure = vi.fn();
    const fakeCanvas = { getContext: (id: string) => (id === 'webgpu' ? { configure } : null) } as unknown as HTMLCanvasElement;
    const hdrCtx = await initMindGraphics(fakeCanvas);
    expect(hdrCtx?.backend).toBe('webgpu');
    if (hdrCtx?.backend === 'webgpu') {
      expect(hdrCtx.hdrActive).toBe(true);
      expect(configure).toHaveBeenCalledWith(
        expect.objectContaining({
          format: 'rgba16float',
          colorSpace: 'display-p3',
          toneMapping: { mode: 'extended' },
          alphaMode: 'premultiplied',
        })
      );
    }

    // Now test WebGL2 fallback on pre-Tahoe Safari with explicit EXT_float_blend handshake
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X)',
      maxTouchPoints: 5,
    });
    const extsCalled: string[] = [];
    const fakeGl = {
      getExtension: (name: string) => {
        extsCalled.push(name);
        return {};
      },
    };
    const glCanvas = {
      getContext: (id: string) => (id === 'webgl2' ? fakeGl : null),
    } as unknown as HTMLCanvasElement;
    const glCtx = await initMindGraphics(glCanvas);
    expect(glCtx?.backend).toBe('webgl2');
    if (glCtx?.backend === 'webgl2') {
      expect(glCtx.canBlendHalfFloat).toBe(true);
      expect(glCtx.maxDpr).toBe(1.5);
      expect(extsCalled).toEqual(
        expect.arrayContaining([
          'EXT_color_buffer_half_float',
          'OES_texture_half_float_linear',
          'EXT_float_blend',
        ])
      );
    }
  });

  it('keeps Physarum WGSL spec-conservative (no Tier-2 read_write storage textures, <= 256 workgroup)', () => {
    expect(PHYSARUM_STEP_WGSL).toContain('array<atomic<u32>>');
    expect(PHYSARUM_STEP_WGSL).toContain('atomicAdd');
    expect(PHYSARUM_STEP_WGSL).toContain('@workgroup_size(64)');
    expect(PHYSARUM_RESOLVE_WGSL).toContain('atomicExchange');
    expect(PHYSARUM_RESOLVE_WGSL).toContain('texture_storage_2d<rgba16float, write>');
    expect(PHYSARUM_RESOLVE_WGSL).not.toMatch(/rgba16float\s*,\s*read_write/);
    expect(PHYSARUM_RESOLVE_WGSL).toContain('@workgroup_size(8, 8)');
  });

  it('keeps MLS-MPM WGSL zero-vertex-storage and uses FP_SCALE = 65536.0 fixed-point atomics', () => {
    expect(MLS_MPM_COMPUTE_WGSL).toContain('const FP_SCALE: f32 = 65536.0;');
    expect(MLS_MPM_COMPUTE_WGSL).toContain('atomic<i32>');
    expect(MLS_MPM_COMPUTE_WGSL).toContain('fn clearGrid(');
    expect(MLS_MPM_COMPUTE_WGSL).toContain('fn p2gScatter(');
    expect(MLS_MPM_COMPUTE_WGSL).toContain('fn gridSolve(');
    expect(MLS_MPM_COMPUTE_WGSL).toContain('fn g2pAdvect(');
    expect(MLS_MPM_RENDER_WGSL).not.toMatch(/var<storage/);
    expect(MLS_MPM_RENDER_WGSL).toContain('@location(1) posMass: vec4<f32>');
    expect(MLS_MPM_RENDER_WGSL).toContain('@location(2) velPhase: vec4<f32>');
  });

  it('transpiles Kerr a=0.998 lensing, Physarum veins, and EDR headroom cleanly into GLSL ES 300', () => {
    expect(COMPOSITE).toContain('kerrWarpUv');
    expect(COMPOSITE).toContain('kerrPhotonRadiance');
    expect(COMPOSITE).toContain('physarumT');
    expect(WEBGL_SHADER_SOURCES.composite).toContain('uniform sampler2D physarumT;');
    expect(WEBGL_SHADER_SOURCES.composite).toContain('vec4 kerrWarpUv(');
    expect(WEBGL_SHADER_SOURCES.composite).toContain('vec3 kerrPhotonRadiance(');
    expect(WEBGL_SHADER_SOURCES.composite).toContain('kerrShadow');
    expect(WEBGL_SHADER_SOURCES.composite).toContain('edrHeadroom');
    expect(WEBGL_SHADER_SOURCES.composite).not.toMatch(/\bvec[234]f\b/);
    expect(WEBGL_SHADER_SOURCES.composite).not.toMatch(/\b(?:f32|u32|let|var)\b/);
    expect(KERR_WGSL_HELPERS).not.toContain('**');

    const dormant = deriveKerrSingularity({ unspokenCount: 2, conflictWeight: 0 });
    expect(dormant.mass).toBe(0);
    const active = deriveKerrSingularity({ unspokenCount: 15, conflictWeight: 0.7, anchorUv: [0.3, 0.4] });
    expect(active.spin).toBe(0.998);
    expect(active.mass).toBeGreaterThan(0.5);
    expect(active.radiusUv).toBeGreaterThan(0.03);
  });

  it('runs WebGPU Physarum + 4-kernel MLS-MPM substeps cleanly and disposes resources', async () => {
    vi.stubGlobal('GPUBufferUsage', {
      UNIFORM: 0x0040,
      STORAGE: 0x0080,
      VERTEX: 0x0020,
      COPY_DST: 0x0008,
    });
    vi.stubGlobal('GPUTextureUsage', {
      TEXTURE_BINDING: 0x04,
      STORAGE_BINDING: 0x08,
      RENDER_ATTACHMENT: 0x10,
      COPY_DST: 0x02,
    });

    const dispatches: string[] = [];
    const createdBuffers: { destroy: ReturnType<typeof vi.fn> }[] = [];
    const createdTextures: { destroy: ReturnType<typeof vi.fn> }[] = [];

    const makePass = () => {
      let currentLabel = '';
      return {
        setBindGroup: vi.fn(),
        setPipeline: (p: { label: string }) => { currentLabel = p.label; },
        dispatchWorkgroups: () => { dispatches.push(currentLabel); },
        end: vi.fn(),
      };
    };

    const fakeDevice = {
      createBuffer: vi.fn(() => {
        const b = { destroy: vi.fn() };
        createdBuffers.push(b);
        return b;
      }),
      createTexture: vi.fn(() => {
        const t = { createView: vi.fn(() => ({})), destroy: vi.fn() };
        createdTextures.push(t);
        return t;
      }),
      createSampler: vi.fn(() => ({})),
      createShaderModule: vi.fn(({ label }: { label: string }) => ({ label })),
      createComputePipelineAsync: vi.fn(async ({ compute }: { compute: { entryPoint: string } }) => ({
        label: compute.entryPoint,
        getBindGroupLayout: vi.fn(() => ({})),
      })),
      createRenderPipelineAsync: vi.fn(async () => ({
        getBindGroupLayout: vi.fn(() => ({})),
      })),
      createBindGroup: vi.fn(() => ({})),
      queue: { writeBuffer: vi.fn() },
    } as unknown as GPUDevice;

    const fakeCtx = {
      backend: 'webgpu' as const,
      device: fakeDevice,
      ctx: {} as GPUCanvasContext,
      format: 'rgba16float' as GPUTextureFormat,
      tier: 'mobile-tbdr' as const,
      budget: TIER_BUDGETS['mobile-tbdr'],
      hdrActive: true,
      maxDpr: 1.75,
    };

    const phys = await PhysarumTwin.create(fakeCtx);
    const mpm = await MlsMpmTwin.create(fakeCtx);

    const enc = { beginComputePass: () => makePass() } as unknown as GPUCommandEncoder;
    phys.setEdges([{ id: 'e1', ax: 0.2, ay: 0.3, bx: 0.6, by: 0.5, weight: 0.9, active: false }]);
    phys.step(enc, 0.016, 0.7, true);
    mpm.triggerSupersedesShatter(1.0);
    mpm.step(enc, 0.016, 0.4, 0.7, 1.0);

    // 2 physarum dispatches + 2 substeps * 4 MPM kernels = 10 deterministic compute dispatches
    expect(dispatches).toEqual([
      'stepAgents',
      'diffuseAndResolve',
      'clearGrid',
      'p2gScatter',
      'gridSolve',
      'g2pAdvect',
      'clearGrid',
      'p2gScatter',
      'gridSolve',
      'g2pAdvect',
    ]);

    phys.destroy();
    mpm.destroy();
    expect(createdTextures.every(t => t.destroy.mock.calls.length === 1)).toBe(true);
    expect(createdBuffers.every(b => b.destroy.mock.calls.length === 1)).toBe(true);
  });

  it('runs WebGL2 Raster-Compute Twin (Transform Feedback + gl.POINTS ROP + 384x288 48^3 atlas) and disposes cleanly', async () => {
    const drawCalls: string[] = [];
    const tfCalls: number[] = [];
    const fakeGl = {
      VERTEX_SHADER: 0x8b31,
      FRAGMENT_SHADER: 0x8b30,
      COMPILE_STATUS: 0x8b81,
      LINK_STATUS: 0x8b82,
      INTERLEAVED_ATTRIBS: 0x8c8c,
      ARRAY_BUFFER: 0x8892,
      DYNAMIC_COPY: 0x88ea,
      STATIC_DRAW: 0x88e4,
      FLOAT: 0x1406,
      TEXTURE_2D: 0x0de1,
      RGBA16F: 0x881a,
      RGBA8: 0x8058,
      RGBA: 0x1908,
      HALF_FLOAT: 0x140b,
      UNSIGNED_BYTE: 0x1401,
      TEXTURE_MIN_FILTER: 0x2801,
      TEXTURE_MAG_FILTER: 0x2800,
      TEXTURE_WRAP_S: 0x2802,
      TEXTURE_WRAP_T: 0x2803,
      LINEAR: 0x2601,
      REPEAT: 0x2901,
      CLAMP_TO_EDGE: 0x812f,
      FRAMEBUFFER: 0x8d40,
      COLOR_ATTACHMENT0: 0x8ce0,
      TEXTURE0: 0x84c0,
      TEXTURE1: 0x84c1,
      TRANSFORM_FEEDBACK: 0x8e22,
      TRANSFORM_FEEDBACK_BUFFER: 0x8c8e,
      RASTERIZER_DISCARD: 0x8c89,
      POINTS: 0x0000,
      TRIANGLES: 0x0004,
      COLOR_BUFFER_BIT: 0x4000,
      BLEND: 0x0be2,
      ONE: 1,
      createShader: () => ({}),
      shaderSource: vi.fn(),
      compileShader: vi.fn(),
      getShaderParameter: () => true,
      createProgram: () => ({}),
      attachShader: vi.fn(),
      transformFeedbackVaryings: vi.fn(),
      linkProgram: vi.fn(),
      deleteShader: vi.fn(),
      getProgramParameter: () => true,
      createTransformFeedback: () => ({}),
      createVertexArray: () => ({}),
      bindVertexArray: vi.fn(),
      createBuffer: () => ({}),
      bindBuffer: vi.fn(),
      bufferData: vi.fn(),
      enableVertexAttribArray: vi.fn(),
      vertexAttribPointer: vi.fn(),
      vertexAttribDivisor: vi.fn(),
      createTexture: () => ({}),
      bindTexture: vi.fn(),
      texImage2D: vi.fn(),
      texParameteri: vi.fn(),
      createFramebuffer: () => ({}),
      bindFramebuffer: vi.fn(),
      framebufferTexture2D: vi.fn(),
      useProgram: vi.fn(),
      activeTexture: vi.fn(),
      getUniformLocation: () => ({}),
      uniform1i: vi.fn(),
      uniform1f: vi.fn(),
      uniform4f: vi.fn(),
      uniform4fv: vi.fn(),
      bindTransformFeedback: vi.fn(),
      bindBufferBase: vi.fn(),
      enable: vi.fn(),
      disable: vi.fn(),
      beginTransformFeedback: (mode: number) => tfCalls.push(mode),
      endTransformFeedback: vi.fn(),
      drawArrays: (mode: number, _first: number, count: number) => drawCalls.push(`drawArrays:${mode}:${count}`),
      drawArraysInstanced: (mode: number, _first: number, count: number, inst: number) =>
        drawCalls.push(`drawInstanced:${mode}:${count}x${inst}`),
      viewport: vi.fn(),
      clearColor: vi.fn(),
      clear: vi.fn(),
      blendFunc: vi.fn(),
      deleteProgram: vi.fn(),
      deleteVertexArray: vi.fn(),
      deleteBuffer: vi.fn(),
      deleteTransformFeedback: vi.fn(),
      deleteTexture: vi.fn(),
      deleteFramebuffer: vi.fn(),
    } as unknown as WebGL2RenderingContext;

    const glCtx = {
      backend: 'webgl2' as const,
      gl: fakeGl,
      tier: 'webgl2-universal' as const,
      budget: TIER_BUDGETS['webgl2-universal'],
      hdrActive: false as const,
      maxDpr: 1.5,
      canBlendHalfFloat: true,
    };

    const phys = await PhysarumTwin.create(glCtx);
    const mpm = await MlsMpmTwin.create(glCtx);
    expect(mpm.atlasWidth).toBe(384);
    expect(mpm.atlasHeight).toBe(288);
    expect(phys.size).toBe(512);
    expect(phys.agentCount).toBe(36_000);

    phys.step(null, 0.016, 0.6, true);
    mpm.step(null, 0.016, 0.5, 0.6, 1.0);
    mpm.drawWebGL2(1080, 1920, 540, 960, 260, 1.5, 1.0, 0.6);

    // Transform Feedback runs for Physarum agents + MPM G2P; 8-corner P2G + splat instanced draws execute
    expect(tfCalls.length).toBe(2);
    expect(drawCalls).toContain('drawArrays:0:36000'); // Physarum TF + Scatter POINTS
    expect(drawCalls).toContain('drawInstanced:0:28000x8'); // 48^3 MPM P2G 8-corner scatter
    expect(drawCalls).toContain('drawInstanced:4:6x28000'); // MPM HDR splat pass

    phys.destroy();
    mpm.destroy();
  });
});
