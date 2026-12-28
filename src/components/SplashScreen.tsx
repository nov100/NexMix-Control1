import { useEffect, useState } from 'react';
import { useAudioStore } from '../store';
import { NexMixLogoIcon } from './TopBar';

interface SplashScreenProps {
  onDone: () => void;
}

export function SplashScreen({ onDone }: SplashScreenProps) {
  const appVersion = useAudioStore((s) => s.appVersion);
  const [fading, setFading] = useState(false);

  useEffect(() => {
    const fadeTimer = setTimeout(() => setFading(true), 780);
    const doneTimer = setTimeout(() => onDone(), 1080);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(doneTimer);
    };
  }, [onDone]);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 999,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '16px',
        background: 'linear-gradient(155deg, var(--bg-start) 0%, var(--bg-end) 100%)',
        opacity: fading ? 0 : 1,
        transition: 'opacity 300ms ease',
        pointerEvents: fading ? 'none' : 'auto',
      }}
      aria-label="Loading NexMix Control"
    >
      <div
        style={{
          width: '72px',
          height: '72px',
          borderRadius: '20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'linear-gradient(135deg, var(--accent-a), var(--accent-b))',
          boxShadow: '0 12px 40px var(--accent-glow)',
        }}
      >
        <NexMixLogoIcon size={40} />
      </div>
      <div style={{ textAlign: 'center' }}>
        <div
          style={{
            fontSize: '26px',
            fontWeight: 700,
            letterSpacing: '-0.02em',
            background: 'linear-gradient(90deg, var(--text-primary), var(--accent-b))',
            WebkitBackgroundClip: 'text',
            backgroundClip: 'text',
            color: 'transparent',
          }}
        >
          NexMix Control
        </div>
        {appVersion && (
          <div
            className="tabular-mono"
            style={{ fontSize: '12px', fontWeight: 600, color: 'var(--accent-b)', marginTop: '4px' }}
          >
            v{appVersion}
          </div>
        )}
        <div style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '6px' }}>
          กำลังเตรียมระบบควบคุมเสียง NexMix
        </div>
      </div>
    </div>
  );
}
