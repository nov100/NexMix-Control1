import { useRef, useState } from 'react';
import styles from './Fader.module.css';

interface FaderProps {
  value: number; // normalized 0..1 (0%..100%)
  color: string;
  onChange: (next: number) => void;
  ariaLabel: string;
  defaultValue?: number;
  disabled?: boolean;
  onDragStateChange?: (dragging: boolean) => void;
}

const SCALE_PCT = [100, 80, 60, 50, 40, 20, 0];

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/**
 * Tactile studio fader (0% - 100%) supporting relative dragging,
 * Shift key fine precision, mouse wheel, and double-click reset.
 */
export function Fader({
  value,
  color,
  onChange,
  ariaLabel,
  defaultValue = 0.5,
  disabled = false,
  onDragStateChange,
}: FaderProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ startY: number; startVal: number; travelPx: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = wrapRef.current?.getBoundingClientRect();
    const travelPx = Math.max(40, (rect?.height ?? 180) - 36);
    dragRef.current = {
      startY: e.clientY,
      startVal: value,
      travelPx,
    };
    setDragging(true);
    onDragStateChange?.(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || disabled) return;
    const dy = drag.startY - e.clientY;
    const scale = e.shiftKey ? 0.2 : 1.0;
    onChange(clamp01(drag.startVal + (dy / drag.travelPx) * scale));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore already released pointer
    }
    dragRef.current = null;
    setDragging(false);
    onDragStateChange?.(false);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    const step = e.shiftKey ? 0.01 : 0.04;
    const dir = e.deltaY < 0 ? 1 : -1;
    onChange(clamp01(value + dir * step));
  };

  const handleDoubleClick = () => {
    if (disabled) return;
    onChange(defaultValue);
  };

  const percent = clamp01(value) * 100;

  return (
    <div
      ref={wrapRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={ariaLabel}
      aria-disabled={disabled}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(percent)}
      className={`${styles.faderWrap} ${disabled ? styles.faderDisabled : ''}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
      onDoubleClick={handleDoubleClick}
      onKeyDown={(e) => {
        if (disabled) return;
        const step = e.shiftKey ? 0.01 : 0.04;
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          onChange(clamp01(value + step));
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          onChange(clamp01(value - step));
        }
      }}
      title={
        disabled
          ? 'ปิดการใช้งานชั่วคราว'
          : 'ลากขึ้นลงเพื่อปรับระดับ (Shift = ละเอียด, ดับเบิลคลิก = 50%)'
      }
    >
      <div className={styles.scaleTicks} aria-hidden="true">
        {SCALE_PCT.map((pct) => {
          const topPct = 100 - pct;
          const isMajor = pct === 0 || pct === 50 || pct === 100;
          return (
            <div key={pct} className={styles.tickRow} style={{ top: `${topPct}%` }}>
              <span className={isMajor ? styles.tickMajor : styles.tickLine} />
              <span className={isMajor ? styles.tickMajor : styles.tickLine} />
            </div>
          );
        })}
      </div>

      <div className={styles.slot}>
        <div
          className={styles.fill}
          style={{ height: `${percent}%`, background: color }}
        />
        <div
          className={`${styles.thumb} ${dragging ? styles.thumbActive : ''}`}
          style={{ bottom: `${percent}%` }}
        >
          <span className={styles.grip} />
          <span
            className={styles.centerStripe}
            style={{ backgroundColor: color, color }}
          />
          <span className={styles.grip} />
        </div>
      </div>
    </div>
  );
}
