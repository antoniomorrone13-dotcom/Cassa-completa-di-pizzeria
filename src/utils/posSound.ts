let sharedAudioCtx: AudioContext | null = null;
let listenersBound = false;
let audioUnlocked = false;
let lastPointerBeepAt = 0;
let lastPointerSucceeded = false;
let lastBeepAt = 0;

interface AudioPool {
  elements: HTMLAudioElement[];
  index: number;
}

const pools: {
  cassa: AudioPool | null;
  scanOk: AudioPool | null;
  scanWarn: AudioPool | null;
} = {
  cassa: null,
  scanOk: null,
  scanWarn: null,
};

/**
 * Generates an uncompressed PCM WAV data URI synchronously in memory so
 * Android 8.1 WebView / older Chromium terminals can play crisp POS tones
 * via <audio> even if Web Audio API is suspended or restricted.
 */
function buildToneWavDataUri(
  freqStartHz: number,
  freqEndHz: number,
  durationMs: number,
  amplitude: number
): string {
  const sampleRate = 22050;
  const numSamples = Math.max(1, Math.floor((sampleRate * durationMs) / 1000));
  const dataBytes = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  let phase = 0;
  const attackSamples = Math.max(1, Math.floor(sampleRate * 0.004));
  for (let i = 0; i < numSamples; i += 1) {
    const t = i / numSamples;
    const freq = freqStartHz + (freqEndHz - freqStartHz) * t;
    phase += (2 * Math.PI * freq) / sampleRate;
    const attack = i < attackSamples ? i / attackSamples : 1;
    const decay = Math.pow(1 - t, 1.4);
    const sample = Math.sin(phase) * amplitude * attack * decay;
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `data:audio/wav;base64,${btoa(binary)}`;
}

function createPool(
  freqStartHz: number,
  freqEndHz: number,
  durationMs: number,
  amplitude: number,
  size: number = 3
): AudioPool | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') {
    return null;
  }
  const src = buildToneWavDataUri(freqStartHz, freqEndHz, durationMs, amplitude);
  const elements: HTMLAudioElement[] = [];
  for (let i = 0; i < size; i += 1) {
    const el = new Audio(src);
    el.preload = 'auto';
    el.volume = 0.65;
    try {
      el.load();
    } catch {
      // ignore preload errors
    }
    elements.push(el);
  }
  return { elements, index: 0 };
}

function getPool(kind: 'cassa' | 'scanOk' | 'scanWarn'): AudioPool | null {
  if (typeof window === 'undefined') return null;
  if (!pools[kind]) {
    if (kind === 'cassa') {
      pools.cassa = createPool(960, 840, 48, 0.55, 4);
    } else if (kind === 'scanOk') {
      pools.scanOk = createPool(1320, 1480, 90, 0.65, 2);
    } else {
      pools.scanWarn = createPool(880, 700, 110, 0.65, 2);
    }
  }
  return pools[kind];
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

function playWavFromPool(kind: 'cassa' | 'scanOk' | 'scanWarn'): Promise<boolean> {
  const pool = getPool(kind);
  if (!pool || pool.elements.length === 0) return Promise.resolve(false);
  const el = pool.elements[pool.index % pool.elements.length];
  pool.index = (pool.index + 1) % pool.elements.length;

  try {
    el.currentTime = 0;
  } catch {
    // ignore seek error before metadata loads on some Android builds
  }

  try {
    const playPromise = el.play();
    if (playPromise && typeof playPromise.then === 'function') {
      return playPromise
        .then(() => {
          audioUnlocked = true;
          return true;
        })
        .catch(() => false);
    }
    audioUnlocked = true;
    return Promise.resolve(true);
  } catch {
    return Promise.resolve(false);
  }
}

function playWebAudioTone(
  ctx: AudioContext,
  freqStartHz: number,
  freqEndHz: number,
  durationSec: number,
  peakGain: number
): boolean {
  try {
    const startTime = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freqStartHz, startTime);
    osc.frequency.exponentialRampToValueAtTime(freqEndHz, startTime + durationSec);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(startTime);
    osc.stop(startTime + durationSec + 0.008);
    audioUnlocked = true;
    return true;
  } catch {
    return false;
  }
}

export function initPosAudioUnlock(): void {
  if (typeof window === 'undefined' || listenersBound) return;
  listenersBound = true;

  const unlockHandler = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          if (ctx.state === 'running') {
            audioUnlocked = true;
          }
        })
        .catch(() => {});
    } else if (ctx && ctx.state === 'running') {
      audioUnlocked = true;
    }
    // Pre-warm audio pool so first press on Android 8.1 is instant
    void getPool('cassa');
  };

  const events: Array<keyof WindowEventMap> = [
    'touchstart',
    'touchend',
    'pointerdown',
    'mousedown',
    'click',
    'keydown',
  ];

  for (const evt of events) {
    window.addEventListener(evt, unlockHandler, { passive: true, capture: true });
  }
}

/**
 * Emits a reliable, gentle capacitive POS touch beep calibrated for
 * desktop browsers, iOS/Android tablets, and Custom PCPOS Silk 15" (Android 8.1).
 */
export function playSoftCassaBeep(source: 'pointer' | 'click' | 'auto' = 'auto'): void {
  initPosAudioUnlock();
  const nowMs = Date.now();

  if (source === 'click') {
    // Avoid double-beeping when pointerdown already played for the same tap
    if (lastPointerSucceeded && nowMs - lastPointerBeepAt < 350) {
      lastPointerSucceeded = false;
      return;
    }
  }

  if (nowMs - lastBeepAt < 32) return;

  const ctx = getAudioContext();
  if (ctx && ctx.state === 'running') {
    const ok = playWebAudioTone(ctx, 960, 840, 0.046, 0.22);
    if (ok) {
      lastBeepAt = nowMs;
      if (source === 'pointer') {
        lastPointerBeepAt = nowMs;
        lastPointerSucceeded = true;
      }
      return;
    }
  }

  // Fallback / Android 8.1 path when AudioContext is still suspended or missing
  if (ctx && ctx.state === 'suspended') {
    void ctx
      .resume()
      .then(() => {
        if (ctx.state === 'running') {
          audioUnlocked = true;
        }
      })
      .catch(() => {});
  }

  if (source === 'pointer') {
    lastPointerBeepAt = nowMs;
    lastPointerSucceeded = false;
  }

  void playWavFromPool('cassa').then((played) => {
    if (played) {
      lastBeepAt = Date.now();
      if (source === 'pointer') {
        lastPointerSucceeded = true;
      }
    } else if (!audioUnlocked && ctx && ctx.state === 'running') {
      playWebAudioTone(ctx, 960, 840, 0.046, 0.22);
    }
  });
}

/**
 * Distinct acoustic confirmation tone for barcode scanner results.
 */
export function playScanBeep(isKnown: boolean): void {
  initPosAudioUnlock();
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'running') {
    const ok = isKnown
      ? playWebAudioTone(ctx, 1320, 1480, 0.09, 0.26)
      : playWebAudioTone(ctx, 880, 700, 0.11, 0.26);
    if (ok) return;
  }

  if (ctx && ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  void playWavFromPool(isKnown ? 'scanOk' : 'scanWarn');
}

// Auto-bind unlock listeners immediately in browser environments
if (typeof window !== 'undefined') {
  initPosAudioUnlock();
}
