import { useEffect, useRef } from 'react';
import { audioMeterHub } from '../audio/meterHub';
import { useAudioStore } from '../store';

interface MeterProps {
  kind?: 'main' | 'app';
  appId?: string;
  width?: number;
  height?: number;
  orientation?: 'vertical' | 'horizontal';
  className?: string;
}

/**
 * 60fps Canvas LED audio meter with green -> yellow -> red studio gradient
 * and a 1.5-second peak hold bar powered by requestAnimationFrame.
 */
export function Meter({
  kind = 'main',
  appId,
  width = 24,
  height = 160,
  orientation = 'vertical',
  className,
}: MeterProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let rafId = 0;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const render = (now: number) => {
      const state = useAudioStore.getState();

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = canvas.clientWidth || width;
      const cssH = canvas.clientHeight || height;
      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      ctx.fillStyle = '#090d18';
      ctx.fillRect(0, 0, cssW, cssH);

      const drawBar = (
        x: number,
        y: number,
        barW: number,
        barH: number,
        level: number,
        peak: number
      ) => {
        const clamped = Math.max(0, Math.min(1, level));
        const clampedPeak = Math.max(0, Math.min(1, peak));

        if (orientation === 'vertical') {
          const grad = ctx.createLinearGradient(0, y + barH, 0, y);
          grad.addColorStop(0, '#22c55e');
          grad.addColorStop(0.68, '#84cc16');
          grad.addColorStop(0.84, '#facc15');
          grad.addColorStop(0.95, '#f97316');
          grad.addColorStop(1, '#ef4444');

          const fillH = Math.round(barH * clamped);
          if (fillH > 0) {
            ctx.fillStyle = grad;
            ctx.fillRect(x, y + barH - fillH, barW, fillH);
          }

          ctx.fillStyle = 'rgba(9, 13, 24, 0.42)';
          for (let sy = y + 3; sy < y + barH; sy += 4) {
            ctx.fillRect(x, sy, barW, 1);
          }

          if (clampedPeak > 0.02) {
            const py = Math.max(y, Math.min(y + barH - 2, y + barH - barH * clampedPeak));
            ctx.fillStyle = clampedPeak > 0.94 ? '#ef4444' : '#f1f5ff';
            ctx.fillRect(x, py, barW, 2);
          }
        } else {
          const grad = ctx.createLinearGradient(x, 0, x + barW, 0);
          grad.addColorStop(0, '#22c55e');
          grad.addColorStop(0.7, '#84cc16');
          grad.addColorStop(0.86, '#facc15');
          grad.addColorStop(1, '#ef4444');

          const fillW = Math.round(barW * clamped);
          if (fillW > 0) {
            ctx.fillStyle = grad;
            ctx.fillRect(x, y, fillW, barH);
          }

          if (clampedPeak > 0.02) {
            const px = Math.max(x, Math.min(x + barW - 2, x + barW * clampedPeak));
            ctx.fillStyle = clampedPeak > 0.94 ? '#ef4444' : '#f1f5ff';
            ctx.fillRect(px, y, 2, barH);
          }
        }
      };

      if (kind === 'main') {
        const frame = audioMeterHub.sample(state.masterMuted, now);
        const half = Math.floor((cssW - 2) / 2);
        drawBar(0, 0, half, cssH, frame.mainL, frame.peakL);
        drawBar(half + 2, 0, cssW - half - 2, cssH, frame.mainR, frame.peakR);
      } else if (appId) {
        const app = state.sessions.find((s) => s.id === appId);
        const sample = audioMeterHub.sampleApp(
          appId,
          app?.muted ?? false,
          state.masterMuted,
          now
        );
        drawBar(0, 0, cssW, cssH, sample.level, sample.peak);
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [kind, appId, width, height, orientation]);

  return (
    <canvas
      ref={canvasRef}
      className={className}
      style={{
        width: orientation === 'vertical' ? `${width}px` : '100%',
        height: orientation === 'vertical' ? '100%' : `${height}px`,
        flex: orientation === 'vertical' ? 1 : undefined,
        minHeight: orientation === 'vertical' ? 0 : undefined,
        borderRadius: '3px',
        border: '1px solid rgba(255,255,255,0.08)',
        display: 'block',
      }}
      aria-hidden="true"
    />
  );
}
