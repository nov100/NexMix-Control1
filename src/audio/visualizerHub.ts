/**
 * High-frequency Audio Visualizer data hub kept outside React state so 60fps
 * Canvas rendering runs smoothly with zero React re-renders.
 *
 * Strictly consumes real WASAPI loopback FFT / waveform / L-R data emitted by
 * AudioBridge. Never generates random values or synthetic animations; decays
 * smoothly to exact 0 on silence or stop.
 */

export const VISUALIZER_BAND_COUNT = 64;
export const VISUALIZER_WAVEFORM_COUNT = 128;

export interface VisualizerSample {
  bands: Float32Array;
  peaks: Float32Array;
  waveform: Float32Array;
  left: number;
  right: number;
  hasEnergy: boolean;
}

const DATA_TIMEOUT_MS = 160;
const PEAK_HOLD_MS = 520;

class VisualizerHub {
  private rawBands = new Float32Array(VISUALIZER_BAND_COUNT);
  private smoothBands = new Float32Array(VISUALIZER_BAND_COUNT);
  private peakCaps = new Float32Array(VISUALIZER_BAND_COUNT);
  private peakTimestamps = new Float64Array(VISUALIZER_BAND_COUNT);

  private rawWaveform = new Float32Array(VISUALIZER_WAVEFORM_COUNT);
  private smoothWaveform = new Float32Array(VISUALIZER_WAVEFORM_COUNT);

  private rawLeft = 0;
  private rawRight = 0;
  private smoothLeft = 0;
  private smoothRight = 0;

  private lastDataTs = 0;

  public pushFrame(
    bands: number[],
    waveform: number[],
    left: number,
    right: number
  ): void {
    const bLen = Math.min(VISUALIZER_BAND_COUNT, bands.length);
    for (let i = 0; i < bLen; i++) {
      const v = bands[i];
      this.rawBands[i] = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
    }
    for (let i = bLen; i < VISUALIZER_BAND_COUNT; i++) {
      this.rawBands[i] = 0;
    }

    const wLen = Math.min(VISUALIZER_WAVEFORM_COUNT, waveform.length);
    for (let i = 0; i < wLen; i++) {
      const v = waveform[i];
      this.rawWaveform[i] = Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
    }
    for (let i = wLen; i < VISUALIZER_WAVEFORM_COUNT; i++) {
      this.rawWaveform[i] = 0;
    }

    this.rawLeft = Number.isFinite(left) ? Math.max(0, Math.min(1, left)) : 0;
    this.rawRight = Number.isFinite(right) ? Math.max(0, Math.min(1, right)) : 0;
    this.lastDataTs = performance.now();
  }

  public reset(): void {
    this.rawBands.fill(0);
    this.smoothBands.fill(0);
    this.peakCaps.fill(0);
    this.peakTimestamps.fill(0);
    this.rawWaveform.fill(0);
    this.smoothWaveform.fill(0);
    this.rawLeft = 0;
    this.rawRight = 0;
    this.smoothLeft = 0;
    this.smoothRight = 0;
    this.lastDataTs = 0;
  }

  public sample(
    isCapturing: boolean,
    sensitivityPct: number,
    smoothingPct: number,
    now: number
  ): VisualizerSample {
    const live = isCapturing && this.lastDataTs > 0 && now - this.lastDataTs <= DATA_TIMEOUT_MS;

    // Sensitivity 0..100% -> gain multiplier 0.25..2.0 (70% -> ~1.3x)
    const sens = Math.max(0, Math.min(100, sensitivityPct));
    const gain = 0.25 + (sens / 100) * 1.75;

    // Smoothing 0..100% -> frame blend coefficient (60% -> responsive studio glide)
    const sm = Math.max(0, Math.min(100, smoothingPct)) / 100;
    const attackAlpha = 1 - sm * 0.72; // 1.0 (instant) .. 0.28 (smooth)
    const releaseAlpha = live
      ? 0.42 - sm * 0.30 // 0.42 (snappy) .. 0.12 (smooth fall)
      : 0.22; // crisp decay to 0 when stopped/silent

    let hasEnergy = false;

    for (let i = 0; i < VISUALIZER_BAND_COUNT; i++) {
      const target = live ? Math.min(1, this.rawBands[i] * gain) : 0;
      const cur = this.smoothBands[i];
      let next =
        target >= cur
          ? cur + (target - cur) * attackAlpha
          : cur + (target - cur) * releaseAlpha;
      if (next < 0.001) next = 0;
      this.smoothBands[i] = next;

      if (next >= this.peakCaps[i]) {
        this.peakCaps[i] = next;
        this.peakTimestamps[i] = now;
      } else if (!live || now - this.peakTimestamps[i] > PEAK_HOLD_MS) {
        const drop = live ? 0.012 : 0.025;
        const nextPeak = Math.max(next, this.peakCaps[i] - drop);
        this.peakCaps[i] = nextPeak < 0.001 ? 0 : nextPeak;
      }

      if (next > 0 || this.peakCaps[i] > 0) {
        hasEnergy = true;
      }
    }

    for (let i = 0; i < VISUALIZER_WAVEFORM_COUNT; i++) {
      const target = live ? Math.max(-1, Math.min(1, this.rawWaveform[i] * gain)) : 0;
      const cur = this.smoothWaveform[i];
      let next = cur + (target - cur) * Math.max(0.2, attackAlpha);
      if (Math.abs(next) < 0.001) next = 0;
      this.smoothWaveform[i] = next;
      if (next !== 0) hasEnergy = true;
    }

    const targetL = live ? Math.min(1, this.rawLeft * gain) : 0;
    const targetR = live ? Math.min(1, this.rawRight * gain) : 0;
    this.smoothLeft =
      targetL >= this.smoothLeft
        ? this.smoothLeft + (targetL - this.smoothLeft) * attackAlpha
        : this.smoothLeft + (targetL - this.smoothLeft) * releaseAlpha;
    this.smoothRight =
      targetR >= this.smoothRight
        ? this.smoothRight + (targetR - this.smoothRight) * attackAlpha
        : this.smoothRight + (targetR - this.smoothRight) * releaseAlpha;
    if (this.smoothLeft < 0.001) this.smoothLeft = 0;
    if (this.smoothRight < 0.001) this.smoothRight = 0;
    if (this.smoothLeft > 0 || this.smoothRight > 0) hasEnergy = true;

    return {
      bands: this.smoothBands,
      peaks: this.peakCaps,
      waveform: this.smoothWaveform,
      left: this.smoothLeft,
      right: this.smoothRight,
      hasEnergy,
    };
  }
}

export const visualizerHub = new VisualizerHub();
