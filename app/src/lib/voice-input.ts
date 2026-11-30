// First-class browser voice input (SpeechRecognition / webkitSpeechRecognition)
// paired with an optional WebAudio AnalyserNode mic RMS & breath-shimmer envelope meter.
// Repo mapping: `src/lib/voice-input.ts` (imported as `./lib/voice-input` from `src/Talk.svelte`).

export type VoiceInputState = 'idle' | 'starting' | 'listening' | 'stopping' | 'unsupported' | 'error';

export type TranscriptUpdate = {
  finalText: string;
  interimText: string;
  combined: string;
  isFinal: boolean;
};

export type VoiceSessionOptions = {
  lang?: string;
  /** Pause after finalized speech before firing `onAutoSubmit` when autoSubmit is enabled (ms). */
  autoSubmitPauseMs?: number;
  /** Whether hands-free auto-submit is enabled initially (can be toggled live via `setAutoSubmit`). */
  autoSubmit?: boolean;
  /** Fired whenever interim or finalized words arrive. */
  onTranscript?: (update: TranscriptUpdate) => void;
  /** Fired after a brief natural pause in Voice Mode so Talk submits seamlessly. */
  onAutoSubmit?: (text: string) => void;
  /** Normalized [0..1] mic RMS and high-frequency breath energy for `MindEngine.setVoiceEnvelope`. */
  onEnvelope?: (rms: number, treble: number) => void;
  /** Fired immediately when user speech begins (for instant barge-in over Stara TTS). */
  onSpeechDetected?: () => void;
  /** Lifecycle state transitions. */
  onStateChange?: (state: VoiceInputState) => void;
  /** Friendly human-readable error message. */
  onError?: (message: string, code?: string) => void;
};

export type VoiceSession = {
  readonly supported: boolean;
  readonly state: () => VoiceInputState;
  readonly isListening: () => boolean;
  start: (seedText?: string) => boolean;
  stop: () => void;
  toggle: (seedText?: string) => boolean;
  clearBuffer: () => void;
  setAutoSubmit: (enabled: boolean, pauseMs?: number) => void;
  destroy: () => void;
};

interface SpeechRecognitionAlternativeLike {
  readonly transcript: string;
  readonly confidence: number;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionResultListLike {
  readonly length: number;
  [index: number]: SpeechRecognitionResultLike;
}

interface SpeechRecognitionEventLike extends Event {
  readonly resultIndex: number;
  readonly results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike extends Event {
  readonly error: string;
  readonly message?: string;
}

interface SpeechRecognitionLike extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: ((ev: Event) => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onspeechstart: ((ev: Event) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: ((ev: Event) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as Window & {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isVoiceInputSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as Window & { webkitAudioContext?: typeof AudioContext };
  return window.AudioContext ?? w.webkitAudioContext ?? null;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function joinClean(parts: (string | undefined | null)[]): string {
  return parts
    .map(p => (p ?? '').trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function friendlySpeechError(code: string): string | null {
  switch (code) {
    case 'no-speech':
    case 'aborted':
      return null;
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone access is blocked. Allow microphone permission in your browser settings to speak with Stara.';
    case 'audio-capture':
      return 'No microphone was found on this device.';
    case 'network':
      return 'Voice recognition lost its connection. You can keep typing or tap the mic to try again.';
    default:
      return 'Voice input paused unexpectedly. Tap the mic to continue speaking.';
  }
}

export function createVoiceSession(options: VoiceSessionOptions = {}): VoiceSession {
  const Ctor = getSpeechRecognitionCtor();
  const supported = Ctor !== null;

  let currentState: VoiceInputState = supported ? 'idle' : 'unsupported';
  let destroyed = false;
  let desiredActive = false;
  let autoSubmitEnabled = Boolean(options.autoSubmit);
  let pauseMs = options.autoSubmitPauseMs ?? 1050;

  let seedPrefix = '';
  let finalizedSessionText = '';
  let latestInterimText = '';
  let latestCombined = '';
  let speechAnnouncedThisUtterance = false;

  let recognition: SpeechRecognitionLike | null = null;
  let autoSubmitTimer: ReturnType<typeof setTimeout> | null = null;
  let restartTimer: ReturnType<typeof setTimeout> | null = null;

  // Optional WebAudio RMS & breath envelope meter
  let audioCtx: AudioContext | null = null;
  let mediaStream: MediaStream | null = null;
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let analyserNode: AnalyserNode | null = null;
  let meterRaf = 0;
  let meterSessionToken = 0;
  let smoothedRms = 0;
  let smoothedTreble = 0;

  function setState(next: VoiceInputState) {
    if (destroyed || currentState === next) return;
    currentState = next;
    options.onStateChange?.(next);
  }

  function clearPauseTimer() {
    if (autoSubmitTimer !== null) {
      clearTimeout(autoSubmitTimer);
      autoSubmitTimer = null;
    }
  }

  function clearRestartTimer() {
    if (restartTimer !== null) {
      clearTimeout(restartTimer);
      restartTimer = null;
    }
  }

  function stopAudioMeter(closeCtx = false) {
    meterSessionToken++;
    if (meterRaf) {
      cancelAnimationFrame(meterRaf);
      meterRaf = 0;
    }
    smoothedRms = 0;
    smoothedTreble = 0;
    options.onEnvelope?.(0, 0);

    if (sourceNode) {
      try { sourceNode.disconnect(); } catch { /* ignore */ }
      sourceNode = null;
    }
    analyserNode = null;

    if (mediaStream) {
      for (const track of mediaStream.getTracks()) {
        try { track.stop(); } catch { /* ignore */ }
      }
      mediaStream = null;
    }

    if (audioCtx) {
      if (closeCtx) {
        const ctx = audioCtx;
        audioCtx = null;
        void ctx.close().catch(() => {});
      } else if (audioCtx.state === 'running') {
        void audioCtx.suspend().catch(() => {});
      }
    }
  }

  function startAudioMeter() {
    if (
      destroyed ||
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      return;
    }
    const AudioCtx = getAudioContextCtor();
    if (!AudioCtx) return;

    const token = ++meterSessionToken;
    void navigator.mediaDevices
      .getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      })
      .then(async stream => {
        if (destroyed || !desiredActive || token !== meterSessionToken) {
          for (const track of stream.getTracks()) {
            try { track.stop(); } catch { /* ignore */ }
          }
          return;
        }
        mediaStream = stream;
        if (!audioCtx || audioCtx.state === 'closed') {
          audioCtx = new AudioCtx();
        }
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume().catch(() => {});
        }
        if (destroyed || !desiredActive || token !== meterSessionToken || !audioCtx) {
          stopAudioMeter();
          return;
        }

        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.68;
        source.connect(analyser);
        sourceNode = source;
        analyserNode = analyser;

        const timeBytes = new Uint8Array(analyser.fftSize);
        const freqBytes = new Uint8Array(analyser.frequencyBinCount);

        const sample = () => {
          meterRaf = 0;
          if (destroyed || !desiredActive || token !== meterSessionToken || !analyserNode) return;

          analyserNode.getByteTimeDomainData(timeBytes);
          let sumSq = 0;
          for (let i = 0; i < timeBytes.length; i++) {
            const centered = (timeBytes[i] - 128) / 128;
            sumSq += centered * centered;
          }
          const rawRms = Math.sqrt(sumSq / timeBytes.length);
          const gatedRms = clamp01(Math.max(0, rawRms - 0.012) * 4.2);

          analyserNode.getByteFrequencyData(freqBytes);
          const hiStart = Math.floor(freqBytes.length * 0.42);
          let hiSum = 0;
          const hiCount = Math.max(1, freqBytes.length - hiStart);
          for (let i = hiStart; i < freqBytes.length; i++) {
            hiSum += freqBytes[i] / 255;
          }
          const gatedTreble = clamp01((hiSum / hiCount) * 2.1);

          smoothedRms = smoothedRms * 0.58 + gatedRms * 0.42;
          smoothedTreble = smoothedTreble * 0.62 + gatedTreble * 0.38;
          options.onEnvelope?.(smoothedRms, smoothedTreble);

          meterRaf = requestAnimationFrame(sample);
        };
        meterRaf = requestAnimationFrame(sample);
      })
      .catch(() => {
        // Graceful fallback: SpeechRecognition still works even if raw AudioContext stream is unavailable.
      });
  }

  function triggerAutoSubmitIfReady() {
    clearPauseTimer();
    if (!autoSubmitEnabled || destroyed) return;
    const payload = latestCombined.trim();
    if (!payload) return;
    seedPrefix = '';
    finalizedSessionText = '';
    latestInterimText = '';
    latestCombined = '';
    speechAnnouncedThisUtterance = false;
    options.onAutoSubmit?.(payload);
  }

  function scheduleAutoSubmit(hasFinalChunk: boolean) {
    clearPauseTimer();
    if (!autoSubmitEnabled || !latestCombined.trim()) return;
    const waitMs = hasFinalChunk ? pauseMs : Math.max(1650, pauseMs + 600);
    autoSubmitTimer = setTimeout(() => {
      triggerAutoSubmitIfReady();
    }, waitMs);
  }

  function buildRecognition(): SpeechRecognitionLike | null {
    if (!Ctor) return null;
    const rec = new Ctor();
    rec.lang = options.lang ?? (typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en-US');
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      if (destroyed) return;
      setState('listening');
    };

    rec.onspeechstart = () => {
      if (destroyed) return;
      if (!speechAnnouncedThisUtterance) {
        speechAnnouncedThisUtterance = true;
        options.onSpeechDetected?.();
      }
    };

    rec.onresult = (ev: SpeechRecognitionEventLike) => {
      if (destroyed) return;
      let finalBuf = '';
      let interimBuf = '';
      let sawFinalInEvent = false;

      for (let i = 0; i < ev.results.length; i++) {
        const res = ev.results[i];
        const piece = res?.[0]?.transcript ?? '';
        if (!piece) continue;
        if (res.isFinal) {
          finalBuf += ` ${piece}`;
          if (i >= ev.resultIndex) sawFinalInEvent = true;
        } else {
          interimBuf += ` ${piece}`;
        }
      }

      const cleanFinal = joinClean([finalizedSessionText, finalBuf]);
      const cleanInterim = interimBuf.trim().replace(/\s+/g, ' ');
      const combined = joinClean([seedPrefix, cleanFinal, cleanInterim]);

      if (combined && !speechAnnouncedThisUtterance) {
        speechAnnouncedThisUtterance = true;
        options.onSpeechDetected?.();
      }

      latestInterimText = cleanInterim;
      latestCombined = combined;

      options.onTranscript?.({
        finalText: joinClean([seedPrefix, cleanFinal]),
        interimText: cleanInterim,
        combined,
        isFinal: sawFinalInEvent && cleanInterim.length === 0,
      });

      if (autoSubmitEnabled && combined) {
        scheduleAutoSubmit(sawFinalInEvent && cleanInterim.length === 0);
      }
    };

    rec.onerror = (ev: SpeechRecognitionErrorEventLike) => {
      if (destroyed) return;
      const code = ev.error || 'unknown';
      if (code === 'no-speech') {
        // Quiet room: stay calm without flashing an error banner.
        return;
      }
      if (code === 'aborted' && !desiredActive) {
        return;
      }
      if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture') {
        desiredActive = false;
        clearPauseTimer();
        clearRestartTimer();
        stopAudioMeter();
        setState('error');
        const msg = friendlySpeechError(code);
        if (msg) options.onError?.(msg, code);
        return;
      }
      const msg = friendlySpeechError(code);
      if (msg && !autoSubmitEnabled) {
        desiredActive = false;
        stopAudioMeter();
        setState('error');
        options.onError?.(msg, code);
      }
    };

    rec.onend = () => {
      if (destroyed) return;
      // Preserve finalized words across automatic browser recognition restarts (e.g. Safari/mobile silence cuts).
      if (latestCombined) {
        finalizedSessionText = '';
        seedPrefix = latestCombined;
        latestInterimText = '';
      }

      if (desiredActive && autoSubmitEnabled && latestCombined.trim() && autoSubmitTimer !== null) {
        triggerAutoSubmitIfReady();
        if (!desiredActive) {
          stopAudioMeter();
          setState('idle');
          return;
        }
      }

      if (desiredActive) {
        clearRestartTimer();
        restartTimer = setTimeout(() => {
          if (destroyed || !desiredActive) return;
          try {
            recognition = buildRecognition();
            recognition?.start();
          } catch {
            desiredActive = false;
            stopAudioMeter();
            setState('idle');
          }
        }, 140);
      } else {
        stopAudioMeter();
        if (currentState !== 'error') setState('idle');
      }
    };

    return rec;
  }

  function start(seedText = ''): boolean {
    if (destroyed) return false;
    if (!supported || !Ctor) {
      setState('unsupported');
      options.onError?.(
        'Voice input isn’t supported in this browser. Try Safari, Chrome, or Edge to speak with Stara.',
        'unsupported'
      );
      return false;
    }
    if (desiredActive && (currentState === 'listening' || currentState === 'starting')) {
      return true;
    }

    clearPauseTimer();
    clearRestartTimer();
    seedPrefix = seedText.trim();
    finalizedSessionText = '';
    latestInterimText = '';
    latestCombined = seedPrefix;
    speechAnnouncedThisUtterance = false;
    desiredActive = true;
    setState('starting');

    try {
      if (recognition) {
        try { recognition.abort(); } catch { /* ignore */ }
      }
      recognition = buildRecognition();
      // Start SpeechRecognition synchronously inside the user gesture before async getUserMedia (iOS Safari requirement).
      recognition?.start();
      startAudioMeter();
      return true;
    } catch {
      desiredActive = false;
      stopAudioMeter();
      setState('error');
      options.onError?.('Could not start microphone listening. Tap the mic to try again.', 'start-failed');
      return false;
    }
  }

  function stop(): void {
    desiredActive = false;
    clearPauseTimer();
    clearRestartTimer();
    stopAudioMeter();
    if (recognition) {
      const rec = recognition;
      recognition = null;
      if (currentState === 'listening' || currentState === 'starting') {
        setState('stopping');
      }
      try { rec.stop(); } catch {
        try { rec.abort(); } catch { /* ignore */ }
      }
    }
    if (!destroyed) setState(supported ? 'idle' : 'unsupported');
  }

  function toggle(seedText = ''): boolean {
    if (desiredActive) {
      stop();
      return false;
    }
    return start(seedText);
  }

  function clearBuffer(): void {
    clearPauseTimer();
    seedPrefix = '';
    finalizedSessionText = '';
    latestInterimText = '';
    latestCombined = '';
    speechAnnouncedThisUtterance = false;
  }

  function setAutoSubmit(enabled: boolean, nextPauseMs?: number): void {
    autoSubmitEnabled = enabled;
    if (typeof nextPauseMs === 'number' && nextPauseMs > 0) {
      pauseMs = nextPauseMs;
    }
    if (!enabled) clearPauseTimer();
  }

  function destroy(): void {
    if (destroyed) return;
    desiredActive = false;
    clearPauseTimer();
    clearRestartTimer();
    if (recognition) {
      const rec = recognition;
      recognition = null;
      try { rec.abort(); } catch { /* ignore */ }
    }
    stopAudioMeter(true);
    destroyed = true;
  }

  return {
    supported,
    state: () => currentState,
    isListening: () => desiredActive && (currentState === 'listening' || currentState === 'starting'),
    start,
    stop,
    toggle,
    clearBuffer,
    setAutoSubmit,
    destroy,
  };
}
