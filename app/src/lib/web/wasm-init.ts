import init, { init_lexicon_v2, init_vestige_lexicon, init_vestige_roget } from './instant-core/salience_web_core';
import { gunzipSync } from 'fflate';

let coreInitPromise: Promise<unknown> | undefined;
let corePromise: Promise<unknown> | undefined;
let lexiconPromise: Promise<void> | undefined;
let lexiconsReady = false;

const LEXICON_CACHE = 'vestige-lexicons-v2';

function canHydrateInBrowser(): boolean {
  if (typeof process !== 'undefined' && process.env?.VITEST) return false;
  if (typeof self === 'undefined' || typeof fetch !== 'function') return false;
  const origin = self.location?.origin;
  if (!origin || origin === 'null' || self.location?.hostname === 'stara.test') return false;
  return true;
}

function initCoreOnly(): Promise<unknown> {
  if (!coreInitPromise) {
    coreInitPromise = init().catch(err => {
      coreInitPromise = undefined;
      throw err;
    });
  }
  return coreInitPromise;
}

async function gunzipResponse(response: Response): Promise<Uint8Array> {
  // Fast native streaming path (Chrome 80+, Safari 16.4+), with automatic pure-JS
  // fflate fallback so older iOS WebViews or Safari cached-stream quirks never fail.
  if (typeof DecompressionStream !== 'undefined' && response.body) {
    try {
      const cloned = response.clone();
      const stream = cloned.body!.pipeThrough(new DecompressionStream('gzip'));
      const out = new Uint8Array(await new Response(stream).arrayBuffer());
      if (out.byteLength > 0) return out;
    } catch {
      // Fall through to fflate gunzipSync on raw bytes
    }
  }
  const raw = new Uint8Array(await response.arrayBuffer());
  // Check gzip magic header (0x1f 0x8b); if already decompressed by CDN/SW, return directly.
  if (raw.byteLength >= 2 && raw[0] === 0x1f && raw[1] === 0x8b) {
    return gunzipSync(raw);
  }
  return raw;
}

async function fetchCachedGunzipped(path: string): Promise<Uint8Array> {
  const url = `${self.location.origin}${path}`;
  let response: Response | undefined;
  let cache: Cache | undefined;
  try {
    if (typeof caches !== 'undefined') {
      cache = await caches.open(LEXICON_CACHE);
      response = await cache.match(url);
    }
  } catch {
    cache = undefined;
  }
  if (!response) {
    response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Lexicon archive fetch failed (${response.status}): ${path}`);
    }
    if (cache) {
      try {
        await cache.put(url, response.clone());
      } catch {
        // Ignore quota errors in private browsing; WASM still gets the live buffer.
      }
    }
  }
  return gunzipResponse(response);
}

export function hydrateVestigeLexicons(): Promise<void> {
  if (lexiconsReady) return Promise.resolve();
  if (!canHydrateInBrowser()) return Promise.resolve();
  if (!lexiconPromise) {
    lexiconPromise = (async () => {
      await initCoreOnly();
      const bytes = await fetchCachedGunzipped('/data/stara-lexicon-v2.bin.gz');
      init_lexicon_v2(bytes);
      const decoder = new TextDecoder();
      const rogetPromise = fetchCachedGunzipped('/data/lexicons/roget.gz')
        .then(b => init_vestige_roget(b))
        .catch(() => {});
      const kinds = ['conceptnet', 'wikidata', 'geo_country', 'geo_admin1', 'geo_cities', 'wn_noun', 'wn_verb', 'wn_adj', 'wn_adv'] as const;
      await Promise.all([
        rogetPromise,
        ...kinds.map(kind =>
          fetchCachedGunzipped(`/data/lexicons/${kind}.gz`)
            .then(b => init_vestige_lexicon(kind, decoder.decode(b)))
            .catch(() => {})
        ),
      ]);
      lexiconsReady = true;
    })().catch(() => {
      lexiconPromise = undefined;
    });
  }
  return lexiconPromise;
}

export function areVestigeLexiconsReady(): boolean {
  return lexiconsReady;
}

export function getWasmCore(): Promise<unknown> {
  if (!corePromise) {
    corePromise = initCoreOnly()
      .then(async mod => {
        if (canHydrateInBrowser() && !lexiconsReady) {
          // Await full FST lexicon hydration before first recall/analyze_turn runs (capped at 4.5s on slow networks).
          await Promise.race([
            hydrateVestigeLexicons(),
            new Promise<void>(resolve => setTimeout(resolve, 4500))
          ]);
        }
        return mod;
      })
      .catch(err => {
        corePromise = undefined;
        throw err;
      });
  }
  return corePromise;
}
