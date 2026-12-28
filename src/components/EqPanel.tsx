import { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { calcCompositeEqDb, EQ_PRESETS, formatHz } from '../audio/eq';
import { useAudioStore, type EqPresetId } from '../store';
import styles from './EditorPanels.module.css';

const GRID_FREQS = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
const GRID_DBS = [-15, -10, -5, 0, 5, 10, 15];
const MIN_LOG = Math.log10(20);
const MAX_LOG = Math.log10(20000);
const MAX_DB = 16;

const PAD_LEFT = 30;
const PAD_RIGHT = 10;
const PAD_TOP = 10;
const PAD_BOTTOM = 20;

function freqToX(freq: number, width: number): number {
  const ratio = (Math.log10(Math.max(20, Math.min(20000, freq))) - MIN_LOG) / (MAX_LOG - MIN_LOG);
  return ratio * width;
}

function xToFreq(x: number, width: number): number {
  const ratio = Math.max(0, Math.min(1, x / Math.max(1, width)));
  return Math.pow(10, MIN_LOG + ratio * (MAX_LOG - MIN_LOG));
}

function dbToY(db: number, height: number): number {
  return height * 0.5 - (db / MAX_DB) * (height * 0.44);
}

function yToDb(y: number, height: number): number {
  const db = ((height * 0.5 - y) / Math.max(1, height * 0.44)) * MAX_DB;
  return Math.max(-15, Math.min(15, db));
}

function detectActivePreset(
  bands: Array<{ freq: number; gain: number; q: number }>
): EqPresetId | null {
  for (const key of ['flat', 'bass', 'vocal'] as EqPresetId[]) {
    const ref = EQ_PRESETS[key];
    const match = ref.every((b, idx) => {
      const cur = bands[idx];
      if (!cur) return false;
      return (
        Math.abs(cur.freq - b.freq) <= 2 &&
        Math.abs(cur.gain - b.gain) <= 0.15 &&
        Math.abs(cur.q - b.q) <= 0.05
      );
    });
    if (match) return key;
  }
  return null;
}

/**
 * Full-width interactive 4-band Device-wide EQ Panel backed by Equalizer APO.
 */
export function EqPanel() {
  const eq = useAudioStore((s) => s.eq);
  const apoStatus = useAudioStore((s) => s.apoStatus);
  const bridgeStatus = useAudioStore((s) => s.bridgeStatus);
  const setEqBand = useAudioStore((s) => s.setEqBand);
  const flushEqToApo = useAudioStore((s) => s.flushEqToApo);
  const applyEqPreset = useAudioStore((s) => s.applyEqPreset);
  const toggleEqBypass = useAudioStore((s) => s.toggleEqBypass);
  const resetEq = useAudioStore((s) => s.resetEq);
  const refreshApoStatus = useAudioStore((s) => s.refreshApoStatus);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragBandRef = useRef<number | null>(null);
  const [selectedBand, setSelectedBand] = useState(0);
  const selectedBandRef = useRef(0);
  selectedBandRef.current = selectedBand;

  const isElectron = typeof window !== 'undefined' && Boolean(window.nexmix?.isElectron);
  const canInteract = isElectron && apoStatus.installed && bridgeStatus !== 'unavailable';
  const activePreset = !eq.bypass ? detectActivePreset(eq.bands) : null;

  useEffect(() => {
    let rafId = 0;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const render = () => {
      const state = useAudioStore.getState();

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = canvas.clientWidth || 640;
      const cssH = canvas.clientHeight || 160;
      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      const plotW = Math.max(40, cssW - PAD_LEFT - PAD_RIGHT);
      const plotH = Math.max(40, cssH - PAD_TOP - PAD_BOTTOM);

      // Horizontal dB grid
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (const db of GRID_DBS) {
        const y = PAD_TOP + dbToY(db, plotH);
        ctx.strokeStyle = db === 0 ? 'rgba(241, 245, 255, 0.22)' : 'rgba(139, 150, 184, 0.12)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(PAD_LEFT, y);
        ctx.lineTo(PAD_LEFT + plotW, y);
        ctx.stroke();

        if (db === -15 || db === -5 || db === 0 || db === 5 || db === 15) {
          ctx.fillStyle = 'rgba(139, 150, 184, 0.72)';
          ctx.fillText(db > 0 ? `+${db}` : `${db}`, PAD_LEFT - 5, y);
        }
      }

      // Vertical frequency grid & bottom labels
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (const f of GRID_FREQS) {
        const x = PAD_LEFT + freqToX(f, plotW);
        ctx.strokeStyle = 'rgba(139, 150, 184, 0.12)';
        ctx.beginPath();
        ctx.moveTo(x, PAD_TOP);
        ctx.lineTo(x, PAD_TOP + plotH);
        ctx.stroke();

        if (f === 50 || f === 100 || f === 200 || f === 500 || f === 1000 || f === 2000 || f === 5000 || f === 10000) {
          ctx.fillStyle = 'rgba(139, 150, 184, 0.76)';
          ctx.fillText(formatHz(f), x, PAD_TOP + plotH + 4);
        }
      }

      // Composite 4-band 48 kHz biquad curve
      const bands = state.eq.bands;
      const samples = Math.min(200, Math.round(plotW));
      ctx.beginPath();
      for (let i = 0; i <= samples; i++) {
        const ratio = i / samples;
        const hz = Math.pow(10, MIN_LOG + ratio * (MAX_LOG - MIN_LOG));
        const db = state.eq.bypass ? 0 : calcCompositeEqDb(bands, hz);
        const x = PAD_LEFT + ratio * plotW;
        const y = PAD_TOP + dbToY(Math.max(-MAX_DB, Math.min(MAX_DB, db)), plotH);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }

      if (state.eq.bypass) {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
        ctx.setLineDash([5, 4]);
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        const strokeGrad = ctx.createLinearGradient(PAD_LEFT, 0, PAD_LEFT + plotW, 0);
        strokeGrad.addColorStop(0, '#22d3ee');
        strokeGrad.addColorStop(0.35, '#facc15');
        strokeGrad.addColorStop(0.7, '#f472b6');
        strokeGrad.addColorStop(1, '#60a5fa');
        ctx.strokeStyle = strokeGrad;
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }

      // 4 colored draggable band nodes
      const selIdx = selectedBandRef.current;
      bands.forEach((band, idx) => {
        const nx = PAD_LEFT + freqToX(band.freq, plotW);
        const ny = PAD_TOP + dbToY(state.eq.bypass ? 0 : band.gain, plotH);
        const isSelected = idx === selIdx;

        if (isSelected && !state.eq.bypass) {
          ctx.fillStyle = `${band.color}33`;
          ctx.beginPath();
          ctx.arc(nx, ny, 12, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = state.eq.bypass ? '#64748b' : band.color;
        ctx.beginPath();
        ctx.arc(nx, ny, isSelected ? 7 : 6, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = isSelected ? '#ffffff' : '#0b0e1a';
        ctx.lineWidth = isSelected ? 2 : 1.6;
        ctx.stroke();
      });

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const getPlotCoords = (e: React.PointerEvent<HTMLCanvasElement> | React.WheelEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const plotW = Math.max(40, rect.width - PAD_LEFT - PAD_RIGHT);
    const plotH = Math.max(40, rect.height - PAD_TOP - PAD_BOTTOM);
    const x = e.clientX - rect.left - PAD_LEFT;
    const y = e.clientY - rect.top - PAD_TOP;
    return { x, y, plotW, plotH };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canInteract || e.button !== 0) return;
    const coords = getPlotCoords(e);
    if (!coords) return;

    // Pick closest EQ node within 24px, or fall back to closest node overall
    let bestIdx = 0;
    let bestDist = Infinity;
    eq.bands.forEach((band, idx) => {
      const nx = freqToX(band.freq, coords.plotW);
      const ny = dbToY(eq.bypass ? 0 : band.gain, coords.plotH);
      const dist = Math.hypot(coords.x - nx, coords.y - ny);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = idx;
      }
    });

    setSelectedBand(bestIdx);
    dragBandRef.current = bestIdx;
    e.currentTarget.setPointerCapture(e.pointerId);

    // Move band immediately to clicked position if near plot area
    const nextFreq = xToFreq(coords.x, coords.plotW);
    const nextGain = yToDb(coords.y, coords.plotH);
    setEqBand(bestIdx, { freq: nextFreq, gain: nextGain }, false);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const idx = dragBandRef.current;
    if (idx === null || !canInteract) return;
    const coords = getPlotCoords(e);
    if (!coords) return;

    const nextFreq = xToFreq(coords.x, coords.plotW);
    const nextGain = yToDb(coords.y, coords.plotH);
    setEqBand(idx, { freq: nextFreq, gain: nextGain }, false);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragBandRef.current === null) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore already released pointer
    }
    dragBandRef.current = null;
    flushEqToApo();
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (!canInteract) return;
    e.preventDefault();
    const idx = selectedBandRef.current;
    const band = eq.bands[idx];
    if (!band) return;
    const step = e.shiftKey ? 0.05 : 0.15;
    const nextQ = band.q + (e.deltaY < 0 ? step : -step);
    setEqBand(idx, { q: nextQ }, true);
  };

  const curBand = eq.bands[selectedBand] ?? eq.bands[0];
  const disabledHint = 'ไม่พบ Equalizer APO กรุณาติดตั้งก่อนใช้งาน';

  return (
    <section className={styles.panel} aria-label="Device-wide 4-Band EQ">
      <div className={styles.panelHeader}>
        <div className={styles.titleGroup}>
          <span className={styles.panelTitle}>
            <span className={styles.titleAccentDot} style={{ background: 'var(--mod-eq)' }} />
            4-Band EQ (Equalizer APO)
          </span>
          <span className={styles.scopeNotice}>
            EQ มีผลกับเสียงทั้งอุปกรณ์ ไม่ใช่แยกรายโปรแกรม
          </span>
          {!isElectron ? (
            <span className={`${styles.statusTag} ${styles.statusTagMissing}`}>ใช้งานได้บน Windows</span>
          ) : apoStatus.installed ? (
            <span className={styles.statusTag}>พร้อมใช้งาน</span>
          ) : (
            <span className={`${styles.statusTag} ${styles.statusTagMissing}`}>ไม่พบ Equalizer APO</span>
          )}
        </div>

        <div className={styles.headerActions}>
          <span
            className={`${styles.preampBadge} ${!eq.bypass && eq.preamp < 0 ? styles.preampAtten : ''}`}
            title="ลด Preamp อัตโนมัติตามค่าบูสต์สูงสุดเพื่อป้องกันเสียงแตก"
          >
            Preamp
            <span className={`tabular-mono ${styles.preampVal}`}>
              {eq.preamp > 0 ? `+${eq.preamp.toFixed(1)}` : eq.preamp.toFixed(1)} dB
            </span>
          </span>
          <button
            type="button"
            className={`${styles.toggleBtn} ${activePreset === 'flat' ? styles.toggleBtnActive : ''}`}
            disabled={!canInteract}
            onClick={() => applyEqPreset('flat')}
            title={canInteract ? 'ตั้งค่า EQ แบบเรียบ (Flat)' : disabledHint}
          >
            Flat
          </button>
          <button
            type="button"
            className={`${styles.toggleBtn} ${activePreset === 'bass' ? styles.toggleBtnActive : ''}`}
            disabled={!canInteract}
            onClick={() => applyEqPreset('bass')}
            title={canInteract ? 'เน้นเสียงเบส (Bass)' : disabledHint}
          >
            Bass
          </button>
          <button
            type="button"
            className={`${styles.toggleBtn} ${activePreset === 'vocal' ? styles.toggleBtnActive : ''}`}
            disabled={!canInteract}
            onClick={() => applyEqPreset('vocal')}
            title={canInteract ? 'เน้นเสียงร้อง/เสียงพูด (Vocal)' : disabledHint}
          >
            Vocal
          </button>
          <button
            type="button"
            className={`${styles.toggleBtn} ${eq.bypass ? styles.toggleBtnBypass : ''}`}
            disabled={!canInteract}
            onClick={toggleEqBypass}
            aria-pressed={eq.bypass}
            title={canInteract ? 'ปิด/เปิด EQ ชั่วคราว (Bypass)' : disabledHint}
          >
            {eq.bypass ? 'BYPASSED' : 'Bypass'}
          </button>
          <button
            type="button"
            className={styles.toggleBtn}
            disabled={!canInteract}
            onClick={resetEq}
            title={canInteract ? 'รีเซ็ตทุกแบนด์เป็น 0 dB' : disabledHint}
          >
            Reset
          </button>
        </div>
      </div>

      {isElectron && apoStatus.error && (
        <div className={styles.eqErrorBar} role="alert" title={apoStatus.error}>
          <span>{apoStatus.error}</span>
          <button
            type="button"
            className={styles.toggleBtn}
            onClick={() => refreshApoStatus(false)}
          >
            ลองใหม่
          </button>
        </div>
      )}

      <div className={styles.eqBody}>
        <div
          className={`${styles.eqCanvasBox} ${!canInteract ? styles.disabledCanvasOverlay : ''}`}
        >
          <span className={styles.approxTag}>กราฟประมาณ</span>
          <canvas
            ref={canvasRef}
            className={`${styles.eqCanvas} ${canInteract ? styles.eqCanvasInteractive : ''}`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onWheel={handleWheel}
            aria-label="Interactive 4-band device EQ curve"
            title={
              canInteract
                ? 'ลากจุดเพื่อปรับความถี่และ Gain · หมุนลูกกลิ้งเมาส์เพื่อปรับค่า Q'
                : disabledHint
            }
          />

          {!canInteract && (
            <div className={styles.missingOverlay}>
              <div className={styles.missingTitle}>
                {isElectron
                  ? 'ไม่พบโปรแกรม Equalizer APO บนเครื่องนี้'
                  : 'ไม่สามารถเชื่อมต่อ Equalizer APO บนระบบนี้ได้'}
              </div>
              <div className={styles.missingDesc}>
                {isElectron ? (
                  <>
                    ติดตั้ง Equalizer APO (Windows 64-bit) → เลือกอุปกรณ์เสียงขาออก → รีสตาร์ท Windows 1 ครั้ง
                    แล้วกดปุ่มตรวจหาอีกครั้ง (ดาวน์โหลดได้ที่{' '}
                    <span className={styles.missingUrl}>sourceforge.net/projects/equalizerapo</span>)
                  </>
                ) : (
                  'กรุณาเปิดโปรแกรม NexMix Control บน Windows 10 (64-bit) เพื่อใช้งาน EQ ร่วมกับ Equalizer APO'
                )}
              </div>
              {isElectron && (
                <button
                  type="button"
                  className="studio-btn"
                  onClick={() => refreshApoStatus(true)}
                  style={{
                    height: '28px',
                    padding: '0 12px',
                    fontSize: '11px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    marginTop: '2px',
                  }}
                >
                  <RefreshCw size={12} />
                  ตรวจหาอีกครั้ง
                </button>
              )}
            </div>
          )}
        </div>

        <div className={`${styles.bandsColumn} ${!canInteract ? styles.bandsColumnDisabled : ''}`}>
          {eq.bands.map((band, idx) => (
            <button
              key={band.id}
              type="button"
              className={`${styles.bandRow} ${selectedBand === idx ? styles.bandRowSelected : ''}`}
              onClick={() => setSelectedBand(idx)}
              disabled={!canInteract}
            >
              <div className={styles.bandIdentity}>
                <span className={styles.bandDot} style={{ background: band.color }} />
                <span className={styles.bandName}>{band.label}</span>
              </div>
              <div className={styles.bandStat}>
                <span className={styles.bandStatLabel}>Freq</span>
                <span className={`tabular-mono ${styles.bandStatVal}`}>{formatHz(band.freq)} Hz</span>
              </div>
              <div className={styles.bandStat}>
                <span className={styles.bandStatLabel}>Gain</span>
                <span className={`tabular-mono ${styles.bandStatVal}`}>
                  {band.gain > 0 ? `+${band.gain.toFixed(1)}` : band.gain.toFixed(1)} dB
                </span>
              </div>
              <div className={styles.bandStat}>
                <span className={styles.bandStatLabel}>Q</span>
                <span className={`tabular-mono ${styles.bandStatVal}`}>{band.q.toFixed(2)}</span>
              </div>
            </button>
          ))}

          <div className={styles.qControlRow}>
            <span style={{ fontWeight: 600, color: curBand.color, flexShrink: 0 }}>
              {curBand.label} Q
            </span>
            <input
              type="range"
              min={0.3}
              max={10}
              step={0.05}
              value={curBand.q}
              disabled={!canInteract}
              onChange={(e) => setEqBand(selectedBand, { q: Number.parseFloat(e.target.value) }, false)}
              onMouseUp={flushEqToApo}
              onTouchEnd={flushEqToApo}
              className={styles.qSlider}
              aria-label={`${curBand.label} Q factor`}
            />
            <span className="tabular-mono" style={{ color: 'var(--text-primary)', width: '32px', textAlign: 'right', flexShrink: 0 }}>
              {curBand.q.toFixed(2)}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
