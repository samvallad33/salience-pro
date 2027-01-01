// Floating "Guardian Orb" (#7) — Desktop Document Picture-in-Picture
// Pops a frameless 220x268 living particle Heart above Slack, Mail, iMessage, or VS Code.
// Drag-and-drop or paste any draft text onto the orb for an instant (<2ms) local Strata RSB
// boundary/allergy/promise check before hitting Send in another app.
import type { ReflexMatch } from '../web/reflex-preview';

export type GuardianCheckFn = (draft: string) => Promise<ReflexMatch[]>;
export type GuardianQuota = { tier: 'free' | 'pro'; moments: number; momentsLimit: number; onUpgrade?: () => void };

type DocPiPApi = {
  requestWindow(opts?: { width?: number; height?: number }): Promise<Window>;
  window?: Window | null;
};

export function isGuardianOrbSupported(): boolean {
  return typeof window !== 'undefined' && 'documentPictureInPicture' in window;
}

let activePipWindow: Window | null = null;

export function closeGuardianOrb() {
  try {
    activePipWindow?.close();
  } catch {
    // Already closed.
  }
  activePipWindow = null;
}

export async function openGuardianOrb(
  checkDraft: GuardianCheckFn,
  onFocusMain?: () => void,
  quota?: GuardianQuota
): Promise<boolean> {
  if (!isGuardianOrbSupported()) return false;
  const api = (window as unknown as { documentPictureInPicture: DocPiPApi }).documentPictureInPicture;
  if (activePipWindow && !activePipWindow.closed) {
    activePipWindow.focus();
    return true;
  }

  const pip = await api.requestWindow({ width: 244, height: 272 });
  activePipWindow = pip;
  const doc = pip.document;
  doc.title = 'Stara · Guardian Orb';

  doc.head.innerHTML = `<style>
    *{box-sizing:border-box}
    html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:radial-gradient(circle at 50% 34%,#1c1038 0%,#080513 58%,#030208 100%);color:#f2ecff;font:13px/1.45 ui-sans-serif,system-ui,-apple-system,'Segoe UI Symbol','Apple Symbols','Noto Sans Symbols 2','DejaVu Sans',sans-serif;user-select:none}
    .wrap{display:flex;flex-direction:column;justify-content:space-between;align-items:center;height:100%;padding:10px 12px 10px;gap:6px;transition:background .3s}
    .wrap.alert{background:radial-gradient(circle at 50% 34%,rgba(255,176,74,.28) 0%,rgba(28,16,56,.92) 55%,#05030b 100%)}
    .wrap.drag{outline:1.5px dashed rgba(255,213,138,.75);outline-offset:-4px}
    canvas{width:120px;height:112px;display:block;cursor:pointer}
    .eyebrow{margin:0;font:600 9.5px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.16em;text-transform:uppercase;color:#ffd58a;opacity:.88}
    .status{margin:0;text-align:center;font-size:12px;color:#d6cef2;min-height:36px;max-height:54px;overflow:auto;width:100%;padding:0 2px}
    .status.warn{color:#ffe6b3;font-style:italic}
    .status.ok{color:#7ef5d4}
    textarea{width:100%;resize:none;border:0;border-bottom:1px solid rgba(185,163,255,.35);background:transparent;color:#fff;font:12.5px/1.35 ui-sans-serif,system-ui;padding:4px 2px;outline:none}
    textarea::placeholder{color:#8c84ad}
    .foot{display:flex;justify-content:space-between;width:100%;font:500 10px ui-monospace,Menlo,monospace;color:#8e88ad}
    .foot button{all:unset;cursor:pointer;color:#cfc4f2}
    .foot button:hover{color:#fff}
    .upg{all:unset;cursor:pointer;color:#ffe6b3;text-decoration:underline;text-underline-offset:2px;font-weight:600}
  </style>`;

  doc.body.innerHTML = `
    <div class="wrap" id="wrap">
      <p class="eyebrow">✦ GUARDIAN ORB</p>
      <canvas id="orb" width="240" height="224" title="Click to return to Stara"></canvas>
      <p class="status" id="status">Drop or paste a draft here for live RSB boundary check.</p>
      <textarea id="draft" rows="2" placeholder="Paste or drop text before sending…"></textarea>
      <div class="foot">
        <span id="lat">${quota?.tier === 'free' ? `Free · ${Math.min(quota.moments, quota.momentsLimit)}/${quota.momentsLimit} RSB` : 'Pro · local · ready'}</span>
        <button id="back">open Stara ↗</button>
      </div>
    </div>
  `;

  const wrap = doc.getElementById('wrap')!;
  const canvas = doc.getElementById('orb') as HTMLCanvasElement;
  const statusEl = doc.getElementById('status')!;
  const draftEl = doc.getElementById('draft') as HTMLTextAreaElement;
  const latEl = doc.getElementById('lat')!;
  const backBtn = doc.getElementById('back')!;
  const ctx = canvas.getContext('2d')!;

  let alertEnergy = 0;
  let clearEnergy = 0;
  let running = true;

  // Build symmetrical equal-arc-length mini Cosmic Particle Heart
  const pts: { x: number; y: number; phase: number; s: number }[] = [];
  const N = 220;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const x = 16 * Math.pow(Math.sin(a), 3);
    const y = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) + 2.55;
    const shell = 0.78 + ((i * 37) % 100) / 100 * 0.25;
    pts.push({ x: x * shell, y: y * shell, phase: i * 0.19, s: 1.1 + (i % 3) * 0.45 });
  }

  let raf = 0;
  const t0 = performance.now();
  const draw = (now: number) => {
    if (!running || pip.closed) return;
    const t = (now - t0) / 1000;
    alertEnergy *= 0.985;
    clearEnergy *= 0.96;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    const beat = 1 + 0.055 * Math.sin(t * (alertEnergy > 0.2 ? 6.5 : 3.2)) + alertEnergy * 0.08;
    const scale = 4.25 * beat;

    const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, 88);
    if (alertEnergy > 0.15) {
      grad.addColorStop(0, `rgba(255,214,125,${0.32 + alertEnergy * 0.25})`);
      grad.addColorStop(0.55, 'rgba(255,148,74,0.16)');
    } else if (clearEnergy > 0.15) {
      grad.addColorStop(0, 'rgba(115,245,212,0.28)');
      grad.addColorStop(0.55, 'rgba(138,92,255,0.14)');
    } else {
      grad.addColorStop(0, 'rgba(220,150,255,0.24)');
      grad.addColorStop(0.55, 'rgba(138,92,255,0.12)');
    }
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, 88, 0, Math.PI * 2);
    ctx.fill();

    for (const p of pts) {
      const shimmer = 0.55 + 0.45 * Math.sin(t * 2.4 + p.phase);
      const px = cx + p.x * scale;
      const py = cy + p.y * scale;
      ctx.fillStyle = alertEnergy > 0.15
        ? `rgba(255,${Math.round(195 + 45 * shimmer)},120,${0.6 + 0.35 * shimmer})`
        : clearEnergy > 0.15
          ? `rgba(130,245,215,${0.55 + 0.35 * shimmer})`
          : `rgba(${Math.round(215 + 35 * shimmer)},${Math.round(165 + 45 * shimmer)},255,${0.55 + 0.38 * shimmer})`;
      ctx.beginPath();
      ctx.arc(px, py, p.s, 0, Math.PI * 2);
      ctx.fill();
    }
    raf = pip.requestAnimationFrame(draw);
  };
  raf = pip.requestAnimationFrame(draw);

  const outOfRsb = quota?.tier === 'free' && quota.moments >= quota.momentsLimit;
  const quotaTag = () => quota?.tier === 'free' ? `Free · ${Math.min(quota.moments, quota.momentsLimit)}/${quota.momentsLimit} RSB` : 'Pro · local';
  let timer: ReturnType<typeof setTimeout> | undefined;
  const runCheck = async (text: string) => {
    const trimmed = text.trim();
    if (trimmed.length < 3) {
      wrap.classList.remove('alert');
      statusEl.className = 'status';
      statusEl.textContent = 'Drop or paste a draft here for live RSB boundary check.';
      latEl.textContent = `${quotaTag()} · idle`;
      return;
    }
    const start = performance.now();
    try {
      const hits = await checkDraft(trimmed);
      const ms = Math.max(1, Math.round(performance.now() - start));
      latEl.textContent = `${quotaTag()} · ${ms}ms`;
      if (hits.length) {
        alertEnergy = 1;
        clearEnergy = 0;
        wrap.classList.add('alert');
        statusEl.className = 'status warn';
        if (outOfRsb) {
          statusEl.textContent = '';
          statusEl.appendChild(doc.createTextNode('✦ A forgotten boundary stirred — '));
          const upg = doc.createElement('button');
          upg.className = 'upg';
          upg.textContent = 'Unlock Salience Pro →';
          upg.addEventListener('click', () => { window.focus(); quota?.onUpgrade?.(); });
          statusEl.appendChild(upg);
          return;
        }
        const top = hits[0];
        const entity = top.entity ? top.entity.replace(/^[^:]+:/, '') : 'Memory';
        const snippet = top.content.length > 96 ? `${top.content.slice(0, 95)}…` : top.content;
        statusEl.textContent = `✦ ${entity}: “${snippet}”`;
      } else {
        alertEnergy = 0;
        clearEnergy = 1;
        wrap.classList.remove('alert');
        statusEl.className = 'status ok';
        statusEl.textContent = '✓ All clear · respects every saved boundary and promise.';
      }
    } catch {
      statusEl.className = 'status';
      statusEl.textContent = 'Could not check right now.';
    }
  };

  draftEl.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => void runCheck(draftEl.value), 160);
  });

  // Drag-and-drop any selected text straight from Slack, Mail, iMessage, VS Code!
  wrap.addEventListener('dragover', e => {
    e.preventDefault();
    wrap.classList.add('drag');
  });
  wrap.addEventListener('dragleave', () => wrap.classList.remove('drag'));
  wrap.addEventListener('drop', e => {
    e.preventDefault();
    wrap.classList.remove('drag');
    const dropped = e.dataTransfer?.getData('text/plain') ?? '';
    if (dropped.trim()) {
      draftEl.value = dropped.trim();
      void runCheck(dropped);
    }
  });

  const focusMain = () => {
    window.focus();
    onFocusMain?.();
  };
  canvas.addEventListener('click', focusMain);
  backBtn.addEventListener('click', focusMain);
  pip.addEventListener('pagehide', () => {
    running = false;
    pip.cancelAnimationFrame(raf);
    clearTimeout(timer);
    if (activePipWindow === pip) activePipWindow = null;
  });

  return true;
}
