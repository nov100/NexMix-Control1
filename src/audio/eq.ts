/**
 * Equalizer APO 4-band EQ definitions and 48 kHz biquad display math.
 */

export const SAMPLE_RATE = 48000;

export type EqFilterCode = 'LSC' | 'PK' | 'HSC';

export interface EqBand {
  id: string;
  label: string;
  color: string;
  type: EqFilterCode;
  freq: number; // Hz (20..20000)
  gain: number; // dB (-15..+15)
  q: number; // 0.3..10
}

export interface EqState {
  bypass: boolean;
  preamp: number; // dB (auto negative for headroom)
  bands: [EqBand, EqBand, EqBand, EqBand];
}

export const EQ_PRESETS: Record<'flat' | 'bass' | 'vocal', EqBand[]> = {
  flat: [
    { id: 'low', label: 'Low', color: '#22d3ee', type: 'LSC', freq: 100, gain: 0, q: 0.71 },
    { id: 'lomid', label: 'LoMid', color: '#facc15', type: 'PK', freq: 400, gain: 0, q: 1.41 },
    { id: 'himid', label: 'HiMid', color: '#f472b6', type: 'PK', freq: 2500, gain: 0, q: 1.41 },
    { id: 'high', label: 'High', color: '#60a5fa', type: 'HSC', freq: 8000, gain: 0, q: 0.71 },
  ],
  bass: [
    { id: 'low', label: 'Low', color: '#22d3ee', type: 'LSC', freq: 95, gain: 5, q: 0.71 },
    { id: 'lomid', label: 'LoMid', color: '#facc15', type: 'PK', freq: 320, gain: -2, q: 1.5 },
    { id: 'himid', label: 'HiMid', color: '#f472b6', type: 'PK', freq: 2600, gain: 1.5, q: 1.41 },
    { id: 'high', label: 'High', color: '#60a5fa', type: 'HSC', freq: 9000, gain: 2, q: 0.71 },
  ],
  vocal: [
    { id: 'low', label: 'Low', color: '#22d3ee', type: 'LSC', freq: 110, gain: -2.5, q: 0.71 },
    { id: 'lomid', label: 'LoMid', color: '#facc15', type: 'PK', freq: 420, gain: -1.5, q: 1.8 },
    { id: 'himid', label: 'HiMid', color: '#f472b6', type: 'PK', freq: 3000, gain: 4, q: 1.3 },
    { id: 'high', label: 'High', color: '#60a5fa', type: 'HSC', freq: 9500, gain: 2.5, q: 0.71 },
  ],
};

export function calcAutoPreamp(bands: EqBand[]): number {
  const maxBoost = Math.max(0, ...bands.map((b) => b.gain));
  return maxBoost > 0 ? -Number(maxBoost.toFixed(1)) : 0;
}

export function createInitialEqState(): EqState {
  const bands = EQ_PRESETS.flat.map((b) => ({ ...b })) as EqState['bands'];
  return {
    bypass: false,
    preamp: calcAutoPreamp(bands),
    bands,
  };
}

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a0: number;
  a1: number;
  a2: number;
}

function computeCoeffs(band: EqBand): BiquadCoeffs {
  const freq = Math.max(20, Math.min(20000, band.freq));
  const Q = Math.max(0.3, Math.min(10, band.q));
  const w0 = (2 * Math.PI * freq) / SAMPLE_RATE;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * Q);
  const A = Math.pow(10, band.gain / 40);

  if (band.type === 'LSC') {
    const k = 2 * Math.sqrt(A) * alpha;
    return {
      b0: A * (A + 1 - (A - 1) * cosW0 + k),
      b1: 2 * A * (A - 1 - (A + 1) * cosW0),
      b2: A * (A + 1 - (A - 1) * cosW0 - k),
      a0: A + 1 + (A - 1) * cosW0 + k,
      a1: -2 * (A - 1 + (A + 1) * cosW0),
      a2: A + 1 + (A - 1) * cosW0 - k,
    };
  }

  if (band.type === 'HSC') {
    const k = 2 * Math.sqrt(A) * alpha;
    return {
      b0: A * (A + 1 + (A - 1) * cosW0 + k),
      b1: -2 * A * (A - 1 + (A + 1) * cosW0),
      b2: A * (A + 1 + (A - 1) * cosW0 - k),
      a0: A + 1 - (A - 1) * cosW0 + k,
      a1: 2 * (A - 1 - (A + 1) * cosW0),
      a2: A + 1 - (A - 1) * cosW0 - k,
    };
  }

  return {
    b0: 1 + alpha * A,
    b1: -2 * cosW0,
    b2: 1 - alpha * A,
    a0: 1 + alpha / A,
    a1: -2 * cosW0,
    a2: 1 - alpha / A,
  };
}

export function calcCompositeEqDb(bands: EqBand[], freqHz: number): number {
  const w = (2 * Math.PI * freqHz) / SAMPLE_RATE;
  const cos1 = Math.cos(w);
  const sin1 = Math.sin(w);
  const cos2 = Math.cos(2 * w);
  const sin2 = Math.sin(2 * w);

  let total = 0;
  for (const band of bands) {
    if (Math.abs(band.gain) < 0.01) continue;
    const c = computeCoeffs(band);
    const numRe = c.b0 + c.b1 * cos1 + c.b2 * cos2;
    const numIm = -(c.b1 * sin1 + c.b2 * sin2);
    const denRe = c.a0 + c.a1 * cos1 + c.a2 * cos2;
    const denIm = -(c.a1 * sin1 + c.a2 * sin2);
    const denMagSq = denRe * denRe + denIm * denIm;
    if (denMagSq > 1e-12) {
      total += 10 * Math.log10(Math.max(1e-12, (numRe * numRe + numIm * numIm) / denMagSq));
    }
  }
  return total;
}

export function formatHz(hz: number): string {
  if (hz >= 1000) {
    const khz = hz / 1000;
    return khz >= 10 ? `${khz.toFixed(0)}k` : `${khz.toFixed(1)}k`;
  }
  return `${Math.round(hz)}`;
}
