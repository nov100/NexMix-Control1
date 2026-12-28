/**
 * High-frequency meter hub kept outside React state so 60fps Canvas meters
 * run smoothly without triggering React re-renders.
 *
 * Consumes strictly real Master L/R and per-app peak readings from Windows Core Audio.
 */

export interface MeterFrame {
  mainL: number;
  mainR: number;
  peakL: number;
  peakR: number;
  clipTsL: number;
  clipTsR: number;
}

export interface AppMeterSample {
  level: number;
  peak: number;
}

const PEAK_HOLD_MS = 1500;

interface SmoothPeak {
  level: number;
  peak: number;
  ts: number;
}

class AudioMeterHub {
  private liveLeft = 0;
  private liveRight = 0;
  private hasLiveSignal = false;
  private lastLiveTs = 0;

  private liveAppPeaks = new Map<string, number>();
  private appSmooth = new Map<string, SmoothPeak>();

  private frame: MeterFrame = {
    mainL: 0,
    mainR: 0,
    peakL: 0,
    peakR: 0,
    clipTsL: 0,
    clipTsR: 0,
  };

  public pushLiveMeter(left: number, right: number, apps?: Record<string, number>): void {
    this.liveLeft = Math.max(0, Math.min(1, left));
    this.liveRight = Math.max(0, Math.min(1, right));
    this.hasLiveSignal = true;
    this.lastLiveTs = performance.now();

    if (apps) {
      for (const [id, peak] of Object.entries(apps)) {
        this.liveAppPeaks.set(id, Math.max(0, Math.min(1, peak)));
      }
      for (const existingId of this.liveAppPeaks.keys()) {
        if (!(existingId in apps)) {
          this.liveAppPeaks.delete(existingId);
          this.appSmooth.delete(existingId);
        }
      }
    }
  }

  public isLiveActive(): boolean {
    return this.hasLiveSignal && performance.now() - this.lastLiveTs < 1000;
  }

  public sample(masterMuted: boolean, now: number): MeterFrame {
    const active = this.isLiveActive();
    const targetL = active && !masterMuted ? this.liveLeft : 0;
    const targetR = active && !masterMuted ? this.liveRight : 0;

    // Fast attack, smooth studio release
    this.frame.mainL = targetL >= this.frame.mainL ? targetL : this.frame.mainL * 0.84 + targetL * 0.16;
    this.frame.mainR = targetR >= this.frame.mainR ? targetR : this.frame.mainR * 0.84 + targetR * 0.16;

    // 1.5s peak hold
    if (this.frame.mainL >= this.frame.peakL) {
      this.frame.peakL = this.frame.mainL;
      this.frame.clipTsL = now;
    } else if (now - this.frame.clipTsL > PEAK_HOLD_MS) {
      this.frame.peakL = Math.max(this.frame.mainL, this.frame.peakL - 0.015);
    }

    if (this.frame.mainR >= this.frame.peakR) {
      this.frame.peakR = this.frame.mainR;
      this.frame.clipTsR = now;
    } else if (now - this.frame.clipTsR > PEAK_HOLD_MS) {
      this.frame.peakR = Math.max(this.frame.mainR, this.frame.peakR - 0.015);
    }

    return this.frame;
  }

  public sampleApp(
    appId: string,
    appMuted: boolean,
    masterMuted: boolean,
    now: number
  ): AppMeterSample {
    const active = this.isLiveActive();
    const target = active && !appMuted && !masterMuted ? (this.liveAppPeaks.get(appId) ?? 0) : 0;

    let state = this.appSmooth.get(appId);
    if (!state) {
      state = { level: 0, peak: 0, ts: now };
      this.appSmooth.set(appId, state);
    }

    state.level = target >= state.level ? target : state.level * 0.82 + target * 0.18;

    if (state.level >= state.peak) {
      state.peak = state.level;
      state.ts = now;
    } else if (now - state.ts > PEAK_HOLD_MS) {
      state.peak = Math.max(state.level, state.peak - 0.015);
    }

    return { level: state.level, peak: state.peak };
  }
}

export const audioMeterHub = new AudioMeterHub();
