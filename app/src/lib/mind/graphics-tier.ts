// Progressive WebGPU -> WebGL2 backend & Display-P3 EDR negotiator + iOS 36 MB Jetsam budget guard.
// Routes ~89% of browsers (Desktop Chrome/Edge/Firefox, Safari 26+ Tahoe/iOS 26, Android 12+ Chrome)
// to spec-conservative WebGPU compute, and the remaining ~11% to a WebGL2 Raster-Compute Twin
// (RGBA16F ROP-Additive + Transform Feedback) running the exact same three physical layers.

export type QualityTier = 'desktop-ultra' | 'mobile-tbdr' | 'webgl2-universal';

export type TierBudget = {
  tier: QualityTier;
  mpmGrid: number;
  mpmParticles: number;
  /** Flattened 8x6 slice atlas width/height when running on WebGL2 (48^3 -> 384x288). */
  mpmAtlasWidth: number;
  mpmAtlasHeight: number;
  physarumSize: number;
  physarumAgents: number;
  maxDpr: number;
  edrPeakLuminance: number;
  maxWorkgroupSize: number;
};

export const TIER_BUDGETS: Record<QualityTier, TierBudget> = {
  'desktop-ultra': {
    tier: 'desktop-ultra',
    mpmGrid: 96,
    mpmParticles: 100_000,
    mpmAtlasWidth: 0,
    mpmAtlasHeight: 0,
    physarumSize: 1024,
    physarumAgents: 400_000,
    maxDpr: 2.0,
    edrPeakLuminance: 4.0,
    maxWorkgroupSize: 256,
  },
  'mobile-tbdr': {
    tier: 'mobile-tbdr',
    mpmGrid: 64,
    mpmParticles: 45_000,
    mpmAtlasWidth: 0,
    mpmAtlasHeight: 0,
    physarumSize: 512,
    physarumAgents: 50_000,
    maxDpr: 1.75,
    edrPeakLuminance: 2.6,
    maxWorkgroupSize: 64,
  },
  'webgl2-universal': {
    tier: 'webgl2-universal',
    mpmGrid: 48,
    mpmParticles: 28_000,
    mpmAtlasWidth: 384, // 8 columns * 48
    mpmAtlasHeight: 288, // 6 rows * 48 (48 slices total)
    physarumSize: 512,
    physarumAgents: 36_000,
    maxDpr: 1.5,
    edrPeakLuminance: 1.0,
    maxWorkgroupSize: 0,
  },
};

export type MindGraphicsContext =
  | {
      backend: 'webgpu';
      device: GPUDevice;
      ctx: GPUCanvasContext;
      format: GPUTextureFormat;
      tier: QualityTier;
      budget: TierBudget;
      hdrActive: boolean;
      maxDpr: number;
    }
  | {
      backend: 'webgl2';
      gl: WebGL2RenderingContext;
      tier: 'webgl2-universal';
      budget: TierBudget;
      hdrActive: false;
      maxDpr: number;
      canBlendHalfFloat: boolean;
    };

export function detectTouchMobile(): boolean {
  if (typeof navigator === 'undefined') return false;
  const uaMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent ?? '');
  const touchTablet =
    (navigator.maxTouchPoints ?? 0) > 1 &&
    typeof window !== 'undefined' &&
    window.innerWidth < 1024;
  return uaMobile || touchTablet;
}

/**
 * Estimates simulation + fullscreen HDR VRAM in bytes so mobile-tbdr strictly stays
 * under Apple iOS WebContent Jetsam limits (simulation <= 18 MB; total GPU <= 36 MB).
 */
export function estimatePhysicsVramBytes(
  tier: QualityTier,
  cssWidth = 430,
  cssHeight = 932,
  rawDpr = 3.0
): { simulationBytes: number; attachmentsBytes: number; totalBytes: number } {
  const b = TIER_BUDGETS[tier];
  const effectiveDpr = Math.min(rawDpr || 1, b.maxDpr);
  const pw = Math.max(1, Math.floor(cssWidth * effectiveDpr));
  const ph = Math.max(1, Math.floor(cssHeight * effectiveDpr));

  // Split MPM buffers: 32B ParticleRenderBuffer + 64B ParticleSimBuffer (or ping-pong 32B VBOs on WebGL2)
  const mpmGridBytes =
    tier === 'webgl2-universal'
      ? b.mpmAtlasWidth * b.mpmAtlasHeight * 8 * 2 // ping-pong RGBA16F atlas (8 bytes/px * 2)
      : b.mpmGrid * b.mpmGrid * b.mpmGrid * 16; // 4 x atomic<i32>
  const mpmParticlesBytes =
    tier === 'webgl2-universal'
      ? b.mpmParticles * 32 * 2 // ping-pong Transform Feedback VBOs
      : b.mpmParticles * (32 + 64); // Split STORAGE|VERTEX (32B) + STORAGE (64B)

  // Physarum: 2 x RGBA16F ping-pong + atomic/deposit buffer + agent state
  const physTexBytes = b.physarumSize * b.physarumSize * 8 * 2;
  const physDepositBytes =
    tier === 'webgl2-universal'
      ? b.physarumSize * b.physarumSize * 8
      : b.physarumSize * b.physarumSize * 4;
  const physAgentBytes =
    tier === 'webgl2-universal'
      ? b.physarumAgents * 16 * 2
      : b.physarumAgents * 16;

  const simulationBytes =
    mpmGridBytes + mpmParticlesBytes + physTexBytes + physDepositBytes + physAgentBytes;

  // Fullscreen HDR RGBA16F target (8 B/px) + 5 bloom mips (~0.33x area)
  const hdrPx = pw * ph;
  const attachmentsBytes = Math.round(hdrPx * 8 * 1.333);

  return {
    simulationBytes,
    attachmentsBytes,
    totalBytes: simulationBytes + attachmentsBytes,
  };
}

export async function initMindGraphics(canvas: HTMLCanvasElement): Promise<MindGraphicsContext | null> {
  const isTouchMobile = detectTouchMobile();

  // 1. Probe WebGPU (HTTPS Secure Context; ~89% global browser share in Nov 2026)
  if (typeof navigator !== 'undefined' && 'gpu' in navigator && navigator.gpu) {
    try {
      const adapter = await navigator.gpu.requestAdapter({
        powerPreference: isTouchMobile ? 'low-power' : 'high-performance',
      });
      if (adapter) {
        // Explicit baseline-conservative requestDevice (maxWorkgroupSize <= 256, zero Tier-2 requirement)
        const device = await adapter.requestDevice();
        let ctx: GPUCanvasContext | null = null;
        if (typeof document !== 'undefined' && typeof HTMLCanvasElement !== 'undefined' && canvas instanceof HTMLCanvasElement) {
          const probe = document.createElement('canvas');
          const probeCtx = probe.getContext('webgpu') as GPUCanvasContext | null;
          ctx = probeCtx ? (canvas.getContext('webgpu') as GPUCanvasContext | null) : null;
        } else {
          ctx = canvas.getContext('webgpu') as GPUCanvasContext | null;
        }
        if (ctx) {
          let hdrActive = false;
          let format: GPUTextureFormat = 'rgba16float';
          try {
            (ctx as GPUCanvasContext & { configure: (c: Record<string, unknown>) => void }).configure({
              device,
              format: 'rgba16float',
              colorSpace: 'display-p3',
              toneMapping: { mode: 'extended' },
              alphaMode: 'premultiplied',
            });
            hdrActive = true;
          } catch {
            format = navigator.gpu.getPreferredCanvasFormat();
            ctx.configure({
              device,
              format,
              alphaMode: 'premultiplied',
            });
          }
          const tier: QualityTier = isTouchMobile ? 'mobile-tbdr' : 'desktop-ultra';
          const budget = TIER_BUDGETS[tier];
          return {
            backend: 'webgpu',
            device,
            ctx,
            format,
            tier,
            budget,
            hdrActive,
            maxDpr: budget.maxDpr,
          };
        }
        device.destroy();
      }
    } catch {
      // Fall through cleanly to WebGL2 Raster-Compute Twin
    }
  }

  // 2. Universal WebGL2 Fallback (~11% devices: iOS 15-18, pre-Tahoe macOS, Firefox Android/Linux)
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false, // Never enable MSAA on mobile FBO pipelines
    powerPreference: 'high-performance',
  });
  if (!gl) return null;

  // Mandatory explicit Safari half-float + float-blend handshake
  const extHalfFloat = gl.getExtension('EXT_color_buffer_half_float');
  const extColorFloat = gl.getExtension('EXT_color_buffer_float');
  const extLinear = gl.getExtension('OES_texture_half_float_linear');
  const extBlend = gl.getExtension('EXT_float_blend');
  const budget = TIER_BUDGETS['webgl2-universal'];

  return {
    backend: 'webgl2',
    gl,
    tier: 'webgl2-universal',
    budget,
    hdrActive: false,
    maxDpr: budget.maxDpr,
    canBlendHalfFloat: Boolean((extHalfFloat || extColorFloat) && extLinear && extBlend),
  };
}
