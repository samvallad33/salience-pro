// Cryptographic "Proof-of-Care" Receipts (#1)
// Signs { memory_id, node_hash, prev_chain_root, timestamp, salt, claim, claim_hash } locally
// with an on-device WebCrypto ECDSA P-256 keypair, renders a shareable 1200x675 Canvas card,
// and encodes a 100% stateless `#verify=...` URL fragment (never sent to Cloudflare servers)
// so anyone can verify the receipt in their browser with zero vault leakage.

export type ProofOfCarePayload = {
  v: 1;
  memory_id: string;
  node_hash: string;
  prev_chain_root: string;
  timestamp: string;
  salt: string;
  claim: string;
  claim_hash: string;
  author?: string;
  pub_jwk: JsonWebKey;
};

export type ProofOfCareReceipt = {
  payload: ProofOfCarePayload;
  sig: string;
  shortHash: string;
};

export type ProofVerificationResult = {
  valid: boolean;
  signatureValid: boolean;
  nodeHashValid: boolean;
  claimHashValid: boolean;
  reason?: string;
  receipt?: ProofOfCareReceipt;
};

const KEYPAIR_STORAGE = 'stara.proof_of_care.ecdsa.v1';

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str: string): Uint8Array<ArrayBuffer> {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function toHex(bytes: Uint8Array): string {
  return [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return toHex(new Uint8Array(digest));
}

function canonicalPayloadString(p: ProofOfCarePayload): string {
  return JSON.stringify({
    v: p.v,
    memory_id: p.memory_id,
    node_hash: p.node_hash,
    prev_chain_root: p.prev_chain_root,
    timestamp: p.timestamp,
    salt: p.salt,
    claim: p.claim,
    claim_hash: p.claim_hash,
    ...(p.author ? { author: p.author } : {}),
    pub_jwk: {
      kty: p.pub_jwk.kty,
      crv: p.pub_jwk.crv,
      x: p.pub_jwk.x,
      y: p.pub_jwk.y,
    },
  });
}

let cachedKeys: { privateKey: CryptoKey; pubJwk: JsonWebKey } | null = null;

async function getDeviceSigningKey(): Promise<{ privateKey: CryptoKey; pubJwk: JsonWebKey }> {
  if (cachedKeys) return cachedKeys;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEYPAIR_STORAGE) : null;
    if (raw) {
      const parsed = JSON.parse(raw) as { priv: JsonWebKey; pub: JsonWebKey };
      if (parsed?.priv && parsed?.pub) {
        const privateKey = await crypto.subtle.importKey(
          'jwk',
          parsed.priv,
          { name: 'ECDSA', namedCurve: 'P-256' },
          false,
          ['sign']
        );
        cachedKeys = { privateKey, pubJwk: parsed.pub };
        return cachedKeys;
      }
    }
  } catch {
    // Regenerate below if storage is unavailable or corrupted.
  }

  const pair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  );
  const priv = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const pubFull = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const pub: JsonWebKey = {
    kty: pubFull.kty,
    crv: pubFull.crv,
    x: pubFull.x,
    y: pubFull.y,
    ext: true,
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(KEYPAIR_STORAGE, JSON.stringify({ priv, pub }));
    }
  } catch {
    // Ephemeral session key if storage quota is blocked.
  }
  cachedKeys = { privateKey: pair.privateKey, pubJwk: pub };
  return cachedKeys;
}

export async function createProofOfCare(opts: {
  memoryId: string;
  claim: string;
  timestamp: string;
  prevChainRoot?: string;
  author?: string;
}): Promise<ProofOfCareReceipt> {
  const claim = opts.claim.trim().slice(0, 420);
  const timestamp = opts.timestamp || new Date().toISOString();
  const saltBytes = crypto.getRandomValues(new Uint8Array(12));
  const salt = toHex(saltBytes);
  const claimHash = await sha256Hex(`${salt}|${claim}`);
  const prevRoot = (opts.prevChainRoot || 'strata-genesis').slice(0, 64);
  const nodeHash = await sha256Hex(`${opts.memoryId}|${timestamp}|${claimHash}|${prevRoot}`);
  const { privateKey, pubJwk } = await getDeviceSigningKey();

  const payload: ProofOfCarePayload = {
    v: 1,
    memory_id: opts.memoryId,
    node_hash: nodeHash,
    prev_chain_root: prevRoot,
    timestamp,
    salt,
    claim,
    claim_hash: claimHash,
    ...(opts.author?.trim() ? { author: opts.author.trim().slice(0, 48) } : {}),
    pub_jwk: pubJwk,
  };

  const canonical = canonicalPayloadString(payload);
  const sigBuf = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    new TextEncoder().encode(canonical)
  );
  const sig = toBase64Url(new Uint8Array(sigBuf));
  return { payload, sig, shortHash: `#${nodeHash.slice(0, 8)}` };
}

export function encodeProofFragment(receipt: ProofOfCareReceipt): string {
  const bytes = new TextEncoder().encode(JSON.stringify({ p: receipt.payload, s: receipt.sig }));
  return toBase64Url(bytes);
}

export function buildVerifyUrl(receipt: ProofOfCareReceipt, origin?: string): string {
  const base = origin ?? (typeof location !== 'undefined' ? `${location.origin}${location.pathname}` : 'https://stara-companion.pages.dev/');
  return `${base}#verify=${encodeProofFragment(receipt)}`;
}

export function decodeProofFragment(fragmentOrUrl: string): ProofOfCareReceipt | null {
  try {
    let encoded = fragmentOrUrl.trim();
    const idx = encoded.indexOf('#verify=');
    if (idx >= 0) encoded = encoded.slice(idx + 8);
    else if (encoded.startsWith('verify=')) encoded = encoded.slice(7);
    const json = new TextDecoder().decode(fromBase64Url(encoded));
    const parsed = JSON.parse(json) as { p?: ProofOfCarePayload; s?: string };
    if (!parsed?.p || typeof parsed.s !== 'string' || parsed.p.v !== 1) return null;
    return {
      payload: parsed.p,
      sig: parsed.s,
      shortHash: `#${String(parsed.p.node_hash || '').slice(0, 8)}`,
    };
  } catch {
    return null;
  }
}

export async function verifyProofOfCare(input: string | ProofOfCareReceipt): Promise<ProofVerificationResult> {
  const receipt = typeof input === 'string' ? decodeProofFragment(input) : input;
  if (!receipt) {
    return { valid: false, signatureValid: false, nodeHashValid: false, claimHashValid: false, reason: 'Malformed proof receipt.' };
  }
  const p = receipt.payload;
  const expectedClaimHash = await sha256Hex(`${p.salt}|${p.claim}`);
  const claimHashValid = expectedClaimHash === p.claim_hash;

  const expectedNodeHash = await sha256Hex(`${p.memory_id}|${p.timestamp}|${p.claim_hash}|${p.prev_chain_root}`);
  const nodeHashValid = expectedNodeHash === p.node_hash;

  let signatureValid = false;
  try {
    const pubKey = await crypto.subtle.importKey(
      'jwk',
      { kty: p.pub_jwk.kty, crv: p.pub_jwk.crv, x: p.pub_jwk.x, y: p.pub_jwk.y, ext: true },
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    const canonical = canonicalPayloadString(p);
    signatureValid = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pubKey,
      fromBase64Url(receipt.sig),
      new TextEncoder().encode(canonical)
    );
  } catch {
    signatureValid = false;
  }

  const valid = claimHashValid && nodeHashValid && signatureValid;
  return {
    valid,
    signatureValid,
    nodeHashValid,
    claimHashValid,
    ...(valid ? {} : { reason: !signatureValid ? 'ECDSA signature mismatch.' : !nodeHashValid ? 'Node hash integrity check failed.' : 'Claim hash mismatch.' }),
    receipt,
  };
}

/** Render a 1200x675 obsidian & molten-gold shareable Proof-of-Care card onto an HTML Canvas. */
export async function renderProofCard(receipt: ProofOfCareReceipt): Promise<Blob | null> {
  if (typeof document === 'undefined') return null;
  const W = 1200, H = 675;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Deep obsidian cosmos background
  const bg = ctx.createRadialGradient(W * 0.78, H * 0.32, 30, W * 0.5, H * 0.5, W * 0.75);
  bg.addColorStop(0, '#1e1038');
  bg.addColorStop(0.45, '#0b0718');
  bg.addColorStop(1, '#04030a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle starlight dust
  let seed = parseInt(receipt.payload.node_hash.slice(0, 8), 16) || 0x51a7;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 160; i++) {
    const x = nextRand() * W;
    const y = nextRand() * H;
    const r = 0.6 + nextRand() * 1.6;
    ctx.fillStyle = i % 7 === 0 ? 'rgba(255,213,138,0.55)' : 'rgba(218,204,255,0.28)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Brilliant, iconic Cosmic Particle Heart on the right (vivid rose-gold silhouette + dual astrolabe rings!)
  const hx = W * 0.80, hy = H * 0.45, hs = 9.8;
  const hGlow = ctx.createRadialGradient(hx, hy, 8, hx, hy, 225);
  hGlow.addColorStop(0, 'rgba(255,214,150,0.62)');
  hGlow.addColorStop(0.32, 'rgba(255,112,166,0.44)');
  hGlow.addColorStop(0.68, 'rgba(138,105,255,0.18)');
  hGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = hGlow;
  ctx.beginPath();
  ctx.arc(hx, hy, 225, 0, Math.PI * 2);
  ctx.fill();

  // Dual celestial astrolabe rings around the Heart
  for (let ring = 0; ring < 2; ring++) {
    ctx.save();
    ctx.translate(hx, hy + 8);
    ctx.rotate(ring === 0 ? -0.34 : 0.42);
    ctx.scale(1, ring === 0 ? 0.36 : 0.46);
    ctx.strokeStyle = ring === 0 ? 'rgba(255,222,150,0.48)' : 'rgba(255,155,198,0.38)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, 178 + ring * 20, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Crisp glowing heart contour trace
  ctx.save();
  ctx.strokeStyle = 'rgba(255,225,180,0.72)';
  ctx.lineWidth = 2.2;
  ctx.shadowColor = '#ff85b3';
  ctx.shadowBlur = 18;
  ctx.beginPath();
  for (let i = 0; i <= 240; i++) {
    const a = (i / 240) * Math.PI * 2;
    const px = 16 * Math.pow(Math.sin(a), 3);
    const py = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) + 2.55;
    const sx = hx + px * hs, sy = hy + py * hs;
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.stroke();
  ctx.restore();

  // 1,100 multi-shell luminous particles filling the Heart
  for (let i = 0; i < 1100; i++) {
    const a = (i / 1100) * Math.PI * 2 + nextRand() * 0.02;
    const px = 16 * Math.pow(Math.sin(a), 3);
    const py = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) + 2.55;
    const shell = i < 420 ? 0.92 + nextRand() * 0.11 : Math.sqrt(nextRand()) * 0.92;
    ctx.fillStyle = shell > 0.86
      ? 'rgba(255,244,214,0.92)'
      : i % 2 === 0
        ? 'rgba(255,158,196,0.78)'
        : 'rgba(255,214,138,0.82)';
    ctx.beginPath();
    ctx.arc(hx + px * shell * hs, hy + py * shell * hs, shell > 0.86 ? 1.85 : 1.1 + nextRand() * 1.1, 0, Math.PI * 2);
    ctx.fill();
  }

  // Hairline golden border
  ctx.strokeStyle = 'rgba(255,213,138,0.22)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(32, 32, W - 64, H - 64);

  // Header eyebrow
  ctx.fillStyle = '#e8b86d';
  ctx.font = '600 16px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText('✦ STARA · CRYPTOGRAPHIC PROOF-OF-CARE', 78, 96);

  // Thin glowing beam
  const beam = ctx.createLinearGradient(78, 0, 520, 0);
  beam.addColorStop(0, '#e8b86d');
  beam.addColorStop(0.6, 'rgba(255,213,138,0.45)');
  beam.addColorStop(1, 'rgba(255,213,138,0)');
  ctx.fillStyle = beam;
  ctx.fillRect(78, 114, 440, 2);

  // Timestamp subtitle
  const prettyDate = new Date(receipt.payload.timestamp).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  ctx.fillStyle = '#cfc5ec';
  ctx.font = '500 20px ui-sans-serif, system-ui, -apple-system, sans-serif';
  ctx.fillText(
    `Hash ${receipt.shortHash} locked into local Strata on ${prettyDate}${receipt.payload.author ? ` · ${receipt.payload.author}` : ''}`,
    78,
    162
  );

  // Wrapped italic serif quote
  ctx.fillStyle = '#ffffff';
  ctx.font = 'italic 400 38px Georgia, "Times New Roman", serif';
  const words = `“${receipt.payload.claim}”`.split(/\s+/);
  const maxW = 720;
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) {
      lines.push(line);
      line = w;
      if (lines.length >= 6) break;
    } else {
      line = test;
    }
  }
  if (line && lines.length < 6) lines.push(line);
  if (lines.length === 6 && words.length > 30) lines[5] = `${lines[5].slice(0, -1)}…”`;

  let qy = 248;
  for (const l of lines) {
    ctx.fillText(l, 78, qy);
    qy += 52;
  }

  // Footer cryptographic metadata
  ctx.fillStyle = 'rgba(255,213,138,0.82)';
  ctx.font = '500 15px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(`ECDSA P-256 + SHA-256 · NODE ${receipt.payload.node_hash.slice(0, 20)}…`, 78, H - 104);
  ctx.fillStyle = 'rgba(186,178,216,0.72)';
  ctx.font = '500 14px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(
    `CHAIN ROOT ${receipt.payload.prev_chain_root.slice(0, 18)}… · STATELESS VERIFICATION · ZERO VAULT LEAKAGE`,
    78,
    H - 72
  );

  return new Promise(resolve => canvas.toBlob(b => resolve(b), 'image/png'));
}
