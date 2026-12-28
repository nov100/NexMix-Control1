import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  SlidersHorizontal,
} from 'lucide-react';
import { visualizerHub, VISUALIZER_BAND_COUNT } from '../audio/visualizerHub';
import {
  useAudioStore,
  type VisualizerColorScheme,
  type VisualizerStyle,
  type VisualizerTheme,
} from '../store';
import styles from './VisualizerView.module.css';

interface StyleOption {
  id: VisualizerStyle;
  label: string;
  enabled: boolean;
}

const STYLE_OPTIONS: StyleOption[] = [
  { id: 'spectrum-bars', label: 'Spectrum Bars', enabled: true },
  { id: 'spectrum-wave', label: 'Spectrum Wave', enabled: false },
  { id: 'circular', label: 'Circular Visualizer', enabled: false },
  { id: 'particle-ring', label: 'Particle Ring', enabled: false },
  { id: 'waveform', label: 'Waveform Line', enabled: false },
  { id: 'spectrum-3d', label: '3D Spectrum', enabled: false },
  { id: 'particle-wave', label: 'Particle Wave', enabled: false },
  { id: 'vu-meter', label: 'VU Meter', enabled: false },
];

const COLOR_OPTIONS: Array<{
  id: VisualizerColorScheme;
  label: string;
  swatch: string;
}> = [
  {
    id: 'rainbow',
    label: 'Rainbow',
    swatch: 'linear-gradient(90deg, #ff3b30, #ff9500, #ffd60a, #34c759, #00c7be, #3b82f6, #a855f7)',
  },
  {
    id: 'cyan-purple',
    label: 'ฟ้า-ม่วง',
    swatch: 'linear-gradient(90deg, #22d3ee, #6366f1, #a855f7)',
  },
  {
    id: 'orange-red',
    label: 'ส้ม-แดง',
    swatch: 'linear-gradient(90deg, #fbbf24, #f97316, #ef4444)',
  },
  {
    id: 'green',
    label: 'เขียว',
    swatch: 'linear-gradient(90deg, #10b981, #22c55e, #a3e635)',
  },
];

const THEME_OPTIONS: Array<{ id: VisualizerTheme; label: string }> = [
  { id: 'neon', label: 'Neon' },
  { id: 'soft', label: 'Soft' },
  { id: 'minimal', label: 'Minimal' },
];

const FREQ_LABELS = ['40 Hz', '120 Hz', '350 Hz', '1 kHz', '4 kHz', '16 kHz'];

function StylePreviewIcon({ id }: { id: VisualizerStyle }) {
  switch (id) {
    case 'spectrum-bars':
      return (
        <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true">
          <rect x="1" y="7" width="2" height="6" rx="0.6" fill="currentColor" />
          <rect x="4.5" y="3" width="2" height="10" rx="0.6" fill="currentColor" />
          <rect x="8" y="5" width="2" height="8" rx="0.6" fill="currentColor" />
          <rect x="11.5" y="1" width="2" height="12" rx="0.6" fill="currentColor" />
        </svg>
      );
    case 'spectrum-wave':
      return (
        <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true">
          <path
            d="M1 11 C3 4, 6 4, 8 8 C10 12, 13 3, 15 6 L15 12 L1 12 Z"
            fill="currentColor"
            opacity="0.7"
          />
        </svg>
      );
    case 'circular':
      return (
        <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true">
          <circle cx="8" cy="7" r="4.5" stroke="currentColor" strokeWidth="1.6" fill="none" />
          <circle cx="8" cy="7" r="1.6" fill="currentColor" />
        </svg>
      );
    case 'particle-ring':
      return (
        <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true">
          <circle cx="8" cy="2" r="1.1" fill="currentColor" />
          <circle cx="12.5" cy="4.5" r="1.1" fill="currentColor" />
          <circle cx="12.5" cy="9.5" r="1.1" fill="currentColor" />
          <circle cx="8" cy="12" r="1.1" fill="currentColor" />
          <circle cx="3.5" cy="9.5" r="1.1" fill="currentColor" />
          <circle cx="3.5" cy="4.5" r="1.1" fill="currentColor" />
        </svg>
      );
    case 'waveform':
      return (
        <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true">
          <path
            d="M1 7 L3.5 7 L5 3 L7.5 11 L9.5 4.5 L11.5 9 L13 7 L15 7"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        </svg>
      );
    case 'spectrum-3d':
      return (
        <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true">
          <path d="M2 11 L5 7 L9 9 L14 3" stroke="currentColor" strokeWidth="1.4" fill="none" opacity="0.6" />
          <path d="M2 13 L5 9 L9 11 L14 5" stroke="currentColor" strokeWidth="1.6" fill="none" />
        </svg>
      );
    case 'particle-wave':
      return (
        <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true">
          <circle cx="2" cy="8" r="1.1" fill="currentColor" />
          <circle cx="5" cy="5" r="1.1" fill="currentColor" />
          <circle cx="8" cy="7" r="1.1" fill="currentColor" />
          <circle cx="11" cy="4" r="1.1" fill="currentColor" />
          <circle cx="14" cy="9" r="1.1" fill="currentColor" />
        </svg>
      );
    case 'vu-meter':
      return (
        <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true">
          <path d="M2 11 A6 6 0 0 1 14 11" stroke="currentColor" strokeWidth="1.4" fill="none" />
          <path d="M8 11 L11.5 5.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
  }
}

function getBarColor(
  index: number,
  total: number,
  scheme: VisualizerColorScheme,
  alpha = 1
): string {
  const t = total <= 1 ? 0 : index / (total - 1);
  if (scheme === 'rainbow') {
    const hue = Math.round(t * 290); // Red/Orange -> Yellow -> Green -> Cyan -> Blue -> Violet
    return `hsla(${hue}, 96%, 56%, ${alpha})`;
  }
  if (scheme === 'cyan-purple') {
    const hue = Math.round(188 + t * 92); // Cyan -> Indigo -> Purple
    return `hsla(${hue}, 92%, 60%, ${alpha})`;
  }
  if (scheme === 'orange-red') {
    const hue = Math.round(44 - t * 44); // Amber -> Orange -> Red
    return `hsla(${hue}, 98%, 56%, ${alpha})`;
  }
  // green
  const hue = Math.round(158 - t * 76); // Emerald -> Green -> Lime
  return `hsla(${hue}, 88%, 52%, ${alpha})`;
}

function drawSpectrumBars(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  bands: Float32Array,
  peaks: Float32Array,
  scheme: VisualizerColorScheme,
  visTheme: VisualizerTheme
): void {
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, width, height);

  const isMinimal = visTheme === 'minimal';
  const isNeon = visTheme === 'neon';
  const padX = Math.max(18, Math.min(48, width * 0.035));
  const padTop = Math.max(20, height * 0.06);
  const labelSpace = 22;
  const usableW = Math.max(1, width - padX * 2);

  // Reserve reflection band below baseline for Neon & Soft themes
  const baselineY = isMinimal
    ? height - labelSpace - 10
    : Math.floor(height * 0.72);
  const maxBarH = Math.max(16, baselineY - padTop);
  const maxReflectH = isMinimal ? 0 : Math.max(10, height - baselineY - labelSpace - 8);

  // Subtle horizontal reference grid (omitted in Minimal)
  if (!isMinimal) {
    ctx.save();
    ctx.strokeStyle = isNeon ? 'rgba(255, 255, 255, 0.06)' : 'rgba(255, 255, 255, 0.04)';
    ctx.lineWidth = 1;
    for (let g = 1; g <= 3; g++) {
      const gy = Math.round(baselineY - (maxBarH * g) / 4) + 0.5;
      ctx.beginPath();
      ctx.moveTo(padX, gy);
      ctx.lineTo(width - padX, gy);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Baseline hairline
  ctx.save();
  ctx.strokeStyle = isMinimal
    ? 'rgba(255, 255, 255, 0.16)'
    : isNeon
      ? 'rgba(255, 255, 255, 0.22)'
      : 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, Math.round(baselineY) + 0.5);
  ctx.lineTo(width - padX, Math.round(baselineY) + 0.5);
  ctx.stroke();
  ctx.restore();

  const count = VISUALIZER_BAND_COUNT;
  const slotW = usableW / count;
  const gap = Math.max(1.5, Math.min(5, slotW * 0.24));
  const barW = Math.max(2, slotW - gap);
  const radius = isMinimal ? 0 : Math.min(4, barW * 0.35);

  for (let i = 0; i < count; i++) {
    const value = bands[i];
    const peak = peaks[i];
    const x = padX + i * slotW + gap * 0.5;
    const barH = Math.max(0, value * maxBarH);

    // Subtle idle floor tick so the 64-band analyzer grid reads clearly even at silence
    if (barH < 1.5 && peak < 0.005) {
      ctx.fillStyle = getBarColor(i, count, scheme, isMinimal ? 0.2 : 0.24);
      ctx.fillRect(x, baselineY - 2, barW, 2);
      continue;
    }

    const barTop = baselineY - barH;
    const baseAlpha = isNeon ? 0.98 : isMinimal ? 0.9 : 0.78;
    const tipColor = getBarColor(i, count, scheme, baseAlpha);
    const botColor = getBarColor(i, count, scheme, isMinimal ? baseAlpha : isNeon ? 0.52 : 0.38);

    // Main vertical bar
    ctx.save();
    if (isNeon) {
      ctx.shadowColor = getBarColor(i, count, scheme, 0.9);
      ctx.shadowBlur = Math.min(18, Math.max(8, barW * 1.4));
    } else if (visTheme === 'soft') {
      ctx.shadowColor = getBarColor(i, count, scheme, 0.45);
      ctx.shadowBlur = Math.min(10, Math.max(4, barW * 0.8));
    }

    const grad = ctx.createLinearGradient(0, barTop, 0, baselineY);
    grad.addColorStop(0, tipColor);
    grad.addColorStop(1, botColor);
    ctx.fillStyle = grad;

    if (radius > 0 && barH > radius * 2) {
      ctx.beginPath();
      ctx.moveTo(x, baselineY);
      ctx.lineTo(x, barTop + radius);
      ctx.quadraticCurveTo(x, barTop, x + radius, barTop);
      ctx.lineTo(x + barW - radius, barTop);
      ctx.quadraticCurveTo(x + barW, barTop, x + barW, barTop + radius);
      ctx.lineTo(x + barW, baselineY);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.fillRect(x, barTop, barW, barH);
    }
    ctx.restore();

    // Falling peak cap
    if (peak > 0.015) {
      const capY = Math.max(padTop, baselineY - peak * maxBarH - 3);
      ctx.save();
      ctx.fillStyle = isNeon
        ? 'rgba(255, 255, 255, 0.9)'
        : getBarColor(i, count, scheme, isMinimal ? 0.95 : 0.72);
      if (isNeon) {
        ctx.shadowColor = getBarColor(i, count, scheme, 0.85);
        ctx.shadowBlur = 6;
      }
      ctx.fillRect(x, capY, barW, 2);
      ctx.restore();
    }

    // Mirror reflection below baseline (Neon & Soft only — disabled in Minimal)
    if (maxReflectH > 0 && barH > 1) {
      const reflH = Math.min(maxReflectH, barH * (isNeon ? 0.48 : 0.34));
      const reflTop = baselineY + 2;
      const rGrad = ctx.createLinearGradient(0, reflTop, 0, reflTop + reflH);
      rGrad.addColorStop(0, getBarColor(i, count, scheme, isNeon ? 0.42 : 0.2));
      rGrad.addColorStop(1, getBarColor(i, count, scheme, 0));
      ctx.fillStyle = rGrad;
      ctx.fillRect(x, reflTop, barW, reflH);
    }
  }

  // Subtle frequency axis ticks (40 Hz -> 16 kHz)
  ctx.save();
  ctx.fillStyle = isMinimal ? 'rgba(255, 255, 255, 0.42)' : 'rgba(255, 255, 255, 0.36)';
  ctx.font = '10px "JetBrains Mono", ui-monospace, monospace';
  ctx.textBaseline = 'bottom';
  for (let i = 0; i < FREQ_LABELS.length; i++) {
    const frac = i / (FREQ_LABELS.length - 1);
    const lx = padX + frac * usableW;
    ctx.textAlign = i === 0 ? 'left' : i === FREQ_LABELS.length - 1 ? 'right' : 'center';
    ctx.fillText(FREQ_LABELS[i], lx, height - 6);
  }
  ctx.restore();
}

export function VisualizerView() {
  const prefs = useAudioStore((s) => s.visualizer);
  const running = useAudioStore((s) => s.visualizerRunning);
  const fullscreen = useAudioStore((s) => s.visualizerFullscreen);
  const captureActive = useAudioStore((s) => s.visualizerCaptureActive);
  const captureDeviceName = useAudioStore((s) => s.visualizerDeviceName);
  const captureError = useAudioStore((s) => s.visualizerError);
  const bridgeStatus = useAudioStore((s) => s.bridgeStatus);
  const bridgeError = useAudioStore((s) => s.bridgeError);
  const deviceName = useAudioStore((s) => s.deviceName);

  const updatePrefs = useAudioStore((s) => s.updateVisualizerPrefs);
  const setRunning = useAudioStore((s) => s.setVisualizerRunning);
  const setFullscreen = useAudioStore((s) => s.setVisualizerFullscreen);

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [windowVisible, setWindowVisible] = useState(true);

  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const rafRef = useRef<number | null>(null);
  const prefsRef = useRef(prefs);
  const shouldCaptureRef = useRef(false);

  prefsRef.current = prefs;

  const isElectron = typeof window !== 'undefined' && Boolean(window.nexmix?.visualizer);
  const isAudioUnavailable = bridgeStatus === 'unavailable' || bridgeStatus === 'error';
  const shouldCapture = isElectron && prefs.enabled && running && windowVisible && !isAudioUnavailable;
  shouldCaptureRef.current = shouldCapture;

  // Close top style dropdown on outside click
  useEffect(() => {
    if (!dropdownOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    return () => window.removeEventListener('pointerdown', handlePointerDown);
  }, [dropdownOpen]);

  // Esc exits fullscreen mode
  useEffect(() => {
    if (!fullscreen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFullscreen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [fullscreen, setFullscreen]);

  // Sync window visibility (minimize / hide to tray / restore / show)
  useEffect(() => {
    const visApi = window.nexmix?.visualizer;
    const winControls = window.nexmix?.windowControls;

    let active = true;
    if (visApi) {
      void visApi.isVisible().then((visible) => {
        if (active) setWindowVisible(visible && !document.hidden);
      });
    } else {
      setWindowVisible(!document.hidden);
    }

    const offWinVis = winControls?.onVisibilityChange((info) => {
      setWindowVisible(info.visible && !document.hidden);
    });

    const onDocVisibility = () => {
      setWindowVisible((prev) => (document.hidden ? false : prev || true));
    };
    document.addEventListener('visibilitychange', onDocVisibility);

    return () => {
      active = false;
      offWinVis?.();
      document.removeEventListener('visibilitychange', onDocVisibility);
    };
  }, []);

  // Start / stop real WASAPI loopback capture based on visibility + enabled + running
  useEffect(() => {
    const visApi = window.nexmix?.visualizer;
    if (!visApi) return;

    if (shouldCapture) {
      void visApi.start();
    } else {
      void visApi.stop();
    }
  }, [shouldCapture]);

  // Guaranteed cleanup when leaving the Audio Visualizer page
  useEffect(() => {
    return () => {
      const visApi = window.nexmix?.visualizer;
      if (visApi) {
        void visApi.stop();
      }
      visualizerHub.reset();
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      // Always exit fullscreen when unmounting the visualizer tab
      useAudioStore.getState().setVisualizerFullscreen(false);
    };
  }, []);

  const renderSingleFrame = useCallback(
    (now: number): boolean => {
      const canvas = canvasRef.current;
      if (!canvas) return false;
      const ctx = canvas.getContext('2d');
      if (!ctx) return false;

      const { w, h } = canvasSizeRef.current;
      if (w <= 0 || h <= 0) return false;

      const p = prefsRef.current;
      const sample = visualizerHub.sample(
        shouldCaptureRef.current,
        p.sensitivity,
        p.smoothing,
        now
      );

      drawSpectrumBars(ctx, w, h, sample.bands, sample.peaks, p.colorScheme, p.visTheme);
      return sample.hasEnergy;
    },
    []
  );

  const ensureLoopRunning = useCallback(() => {
    if (rafRef.current !== null) return;
    const tick = (now: number) => {
      const hasEnergy = renderSingleFrame(now);
      if (shouldCaptureRef.current || hasEnergy) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [renderSingleFrame]);

  // Observe canvas container size cleanly across 1280x720 / 1440x900 / 1920x1080 & fullscreen toggles
  useEffect(() => {
    const wrap = canvasWrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.floor(rect.width));
      const h = Math.max(1, Math.floor(rect.height));
      canvasSizeRef.current = { w, h };
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      renderSingleFrame(performance.now());
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(wrap);

    return () => {
      observer.disconnect();
    };
  }, [renderSingleFrame, fullscreen, prefs.panelOpen]);

  // Kick or smoothly drain the animation loop whenever settings or capture state change
  useEffect(() => {
    ensureLoopRunning();
  }, [
    ensureLoopRunning,
    shouldCapture,
    prefs.colorScheme,
    prefs.visTheme,
    prefs.sensitivity,
    prefs.smoothing,
    prefs.style,
  ]);

  const currentStyleMeta =
    STYLE_OPTIONS.find((item) => item.id === prefs.style) ?? STYLE_OPTIONS[0];

  const handleSelectStyle = (option: StyleOption) => {
    if (!option.enabled) return;
    updatePrefs({ style: option.id });
    setDropdownOpen(false);
  };

  const handleToggleRunning = () => {
    if (!prefs.enabled) return;
    setRunning(!running);
  };

  const activeErrorMessage = !isElectron
    ? 'ไม่สามารถจับเสียงได้ กรุณาเปิด NexMix Control บน Windows 10 (64-bit)'
    : isAudioUnavailable
      ? (bridgeError ?? 'ไม่สามารถเชื่อมต่อระบบเสียง Windows ได้')
      : captureError;

  const statusText = !prefs.enabled
    ? 'ปิดใช้งานอยู่'
    : !running
      ? 'หยุดแสดงผล'
      : captureActive
        ? `กำลังจับเสียงจริง · ${captureDeviceName || deviceName}`
        : 'พร้อมแสดงผลจากอุปกรณ์เสียงที่เลือก';

  return (
    <main className={`${styles.page} ${fullscreen ? styles.fullscreen : ''}`}>
      {/* Header & Top Control Bar */}
      {!fullscreen && (
        <div className={styles.topHeader}>
          <div className={styles.titleBlock}>
            <h1 className={styles.pageTitle}>ตัวอย่างกราฟเสียง (Audio Visualizer)</h1>
            <span className={styles.statusMeta}>{statusText}</span>
          </div>

          <div className={styles.toolbar}>
            {/* Left: Style dropdown (always synced with right panel) */}
            <div className={styles.toolbarLeft}>
              <div className={styles.dropdownWrap} ref={dropdownRef}>
                <button
                  type="button"
                  className={`studio-btn ${styles.styleTrigger}`}
                  onClick={() => setDropdownOpen((v) => !v)}
                  aria-haspopup="listbox"
                  aria-expanded={dropdownOpen}
                  title="เลือกรูปแบบกราฟเสียง"
                >
                  <span className={styles.styleTriggerIcon}>
                    <StylePreviewIcon id={currentStyleMeta.id} />
                  </span>
                  <span className={styles.styleTriggerText}>{currentStyleMeta.label}</span>
                  <ChevronDown size={14} className={styles.chevron} />
                </button>

                {dropdownOpen && (
                  <div className={styles.dropdownMenu} role="listbox" aria-label="รูปแบบกราฟเสียง">
                    {STYLE_OPTIONS.map((opt) => {
                      const selected = prefs.style === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          disabled={!opt.enabled}
                          className={`${styles.dropdownItem} ${selected ? styles.dropdownItemActive : ''}`}
                          onClick={() => handleSelectStyle(opt)}
                        >
                          <span className={styles.dropdownItemIcon}>
                            <StylePreviewIcon id={opt.id} />
                          </span>
                          <span className={styles.dropdownItemLabel}>{opt.label}</span>
                          {selected && <Check size={14} className={styles.checkIcon} />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Graph Theme selector (separate from app theme) */}
              <div className={styles.segmented} role="group" aria-label="Theme ของกราฟ">
                {THEME_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`${styles.segBtn} ${prefs.visTheme === opt.id ? styles.segBtnActive : ''}`}
                    onClick={() => updatePrefs({ visTheme: opt.id })}
                    aria-pressed={prefs.visTheme === opt.id}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Right: More settings toggle & Fullscreen button */}
            <div className={styles.toolbarRight}>
              <button
                type="button"
                className={`studio-btn ${styles.toolBtn} ${prefs.panelOpen ? styles.toolBtnActive : ''}`}
                onClick={() => updatePrefs({ panelOpen: !prefs.panelOpen })}
                aria-pressed={prefs.panelOpen}
                title={prefs.panelOpen ? 'ซ่อนแผงตั้งค่าเพิ่มเติม' : 'แสดงแผงตั้งค่าเพิ่มเติม'}
              >
                <SlidersHorizontal size={14} />
                <span>ตั้งค่าเพิ่มเติม</span>
              </button>

              <button
                type="button"
                className={`studio-btn ${styles.toolBtn}`}
                onClick={() => setFullscreen(true)}
                title="แสดงแบบเต็มหน้าจอ (กด Esc เพื่อออก)"
              >
                <Maximize2 size={14} />
                <span>เต็มจอ</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Workspace Body: Black Canvas Stage + Collapsible Right Settings Panel */}
      <div className={styles.workspace}>
        <section className={styles.stageCard} aria-label="Audio Visualizer Canvas">
          <div className={styles.canvasWrap} ref={canvasWrapRef}>
            <canvas ref={canvasRef} className={styles.canvas} />

            {fullscreen && (
              <button
                type="button"
                className={styles.exitFullscreenBtn}
                onClick={() => setFullscreen(false)}
                title="ออกจากโหมดเต็มจอ (Esc)"
              >
                <Minimize2 size={14} />
                <span>ออกจากเต็มจอ (Esc)</span>
              </button>
            )}

            {activeErrorMessage && (
              <div className={styles.stageOverlay} role="alert">
                <AlertTriangle size={18} className={styles.overlayIconWarn} />
                <span>{activeErrorMessage}</span>
              </div>
            )}

            {!activeErrorMessage && !prefs.enabled && (
              <div className={styles.stageNotice}>ปิดใช้งานกราฟเสียงอยู่</div>
            )}

            {!activeErrorMessage && prefs.enabled && !running && (
              <div className={styles.stageNotice}>หยุดแสดงผลชั่วคราว</div>
            )}
          </div>
        </section>

        {/* Right Settings Panel */}
        {!fullscreen && prefs.panelOpen && (
          <aside className={`studio-panel ${styles.sidePanel}`} aria-label="ตั้งค่ากราฟเสียง">
            <div className={styles.sideScroll}>
              {/* Style List (synced with top dropdown) */}
              <div className={styles.controlGroup}>
                <span className={styles.controlLabel}>รูปแบบกราฟ</span>
                <div className={styles.styleList} role="listbox" aria-label="เลือกรูปแบบกราฟ">
                  {STYLE_OPTIONS.map((opt) => {
                    const selected = prefs.style === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        disabled={!opt.enabled}
                        className={`${styles.styleListItem} ${selected ? styles.styleListItemActive : ''}`}
                        onClick={() => handleSelectStyle(opt)}
                      >
                        <span className={styles.dropdownItemIcon}>
                          <StylePreviewIcon id={opt.id} />
                        </span>
                        <span className={styles.dropdownItemLabel}>{opt.label}</span>
                        {selected && <Check size={13} className={styles.checkIcon} />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Color Palette */}
              <div className={styles.controlGroup}>
                <span className={styles.controlLabel}>สี</span>
                <div className={styles.colorGrid}>
                  {COLOR_OPTIONS.map((opt) => {
                    const active = prefs.colorScheme === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        className={`${styles.colorBtn} ${active ? styles.colorBtnActive : ''}`}
                        onClick={() => updatePrefs({ colorScheme: opt.id })}
                        aria-pressed={active}
                      >
                        <span
                          className={styles.colorSwatch}
                          style={{ background: opt.swatch }}
                          aria-hidden="true"
                        />
                        <span className={styles.colorLabel}>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Sensitivity Slider (default 70%) */}
              <div className={styles.controlGroup}>
                <div className={styles.sliderHead}>
                  <label htmlFor="vis-sensitivity" className={styles.controlLabel}>
                    ความไว
                  </label>
                  <span className={`tabular-mono ${styles.sliderVal}`}>{prefs.sensitivity}%</span>
                </div>
                <input
                  id="vis-sensitivity"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={prefs.sensitivity}
                  onChange={(e) => updatePrefs({ sensitivity: Number(e.target.value) })}
                  className={styles.rangeInput}
                />
              </div>

              {/* Smoothing Slider (default 60%) */}
              <div className={styles.controlGroup}>
                <div className={styles.sliderHead}>
                  <label htmlFor="vis-smoothing" className={styles.controlLabel}>
                    ความลื่นไหล
                  </label>
                  <span className={`tabular-mono ${styles.sliderVal}`}>{prefs.smoothing}%</span>
                </div>
                <input
                  id="vis-smoothing"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={prefs.smoothing}
                  onChange={(e) => updatePrefs({ smoothing: Number(e.target.value) })}
                  className={styles.rangeInput}
                />
              </div>

              {/* Toggles */}
              <div className={styles.toggleGroup}>
                <label className={styles.switchRow}>
                  <span className={styles.switchLabel}>เปิดใช้งาน</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={prefs.enabled}
                    aria-label="เปิดใช้งาน Audio Visualizer"
                    className={`${styles.switchTrack} ${prefs.enabled ? styles.switchOn : ''}`}
                    onClick={() => updatePrefs({ enabled: !prefs.enabled })}
                  >
                    <span className={styles.switchThumb} />
                  </button>
                </label>

                <label className={styles.switchRow}>
                  <span className={styles.switchLabel}>แสดงแบบเต็มหน้าจอ</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={fullscreen}
                    aria-label="แสดงแบบเต็มหน้าจอ"
                    className={`${styles.switchTrack} ${fullscreen ? styles.switchOn : ''}`}
                    onClick={() => setFullscreen(!fullscreen)}
                  >
                    <span className={styles.switchThumb} />
                  </button>
                </label>
              </div>
            </div>

            {/* Start / Stop primary button */}
            <div className={styles.sideFooter}>
              <button
                type="button"
                className={`${styles.runBtn} ${running && prefs.enabled ? styles.runBtnStop : styles.runBtnStart}`}
                disabled={!prefs.enabled}
                onClick={handleToggleRunning}
              >
                {running && prefs.enabled ? (
                  <>
                    <Pause size={15} />
                    <span>หยุด</span>
                  </>
                ) : (
                  <>
                    <Play size={15} />
                    <span>เริ่มแสดงผล</span>
                  </>
                )}
              </button>
            </div>
          </aside>
        )}
      </div>
    </main>
  );
}
