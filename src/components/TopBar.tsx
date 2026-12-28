import { useEffect, useState } from 'react';
import {
  Activity,
  AudioLines,
  FolderOpen,
  Maximize2,
  Minimize2,
  Minus,
  Settings,
  SlidersHorizontal,
  Speaker,
  Square,
  X,
} from 'lucide-react';
import { useAudioStore, type AppView } from '../store';
import styles from './TopBar.module.css';

const NAV_ITEMS: Array<{ id: AppView; label: string; icon: typeof SlidersHorizontal }> = [
  { id: 'mixer', label: 'Mixer', icon: SlidersHorizontal },
  { id: 'profiles', label: 'โปรไฟล์', icon: FolderOpen },
  { id: 'meters', label: 'Meters', icon: Activity },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'visualizer', label: 'Audio Visualizer', icon: AudioLines },
];

export function NexMixLogoIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M5 19V5L19 19V5"
        stroke="#ffffff"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="16.5" y="10.5" width="5" height="3" rx="1.5" fill="#ffffff" />
    </svg>
  );
}

export function TopBar() {
  const activeView = useAudioStore((s) => s.activeView);
  const setActiveView = useAudioStore((s) => s.setActiveView);
  const maxView = useAudioStore((s) => s.maxView);
  const toggleMaxView = useAudioStore((s) => s.toggleMaxView);
  const bridgeStatus = useAudioStore((s) => s.bridgeStatus);
  const deviceName = useAudioStore((s) => s.deviceName);
  const deviceId = useAudioStore((s) => s.deviceId);
  const followDefault = useAudioStore((s) => s.followDefault);
  const devices = useAudioStore((s) => s.devices);
  const selectOutputDevice = useAudioStore((s) => s.selectOutputDevice);
  const appVersion = useAudioStore((s) => s.appVersion);

  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString('th-TH', { hour12: false })
  );
  const [isMaximized, setIsMaximized] = useState(false);

  const isElectron = typeof window !== 'undefined' && Boolean(window.nexmix?.isElectron);

  useEffect(() => {
    const timer = setInterval(() => {
      setClockText(new Date().toLocaleTimeString('th-TH', { hour12: false }));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!window.nexmix) return;
    void window.nexmix.windowControls.isMaximized().then(setIsMaximized);
    return window.nexmix.windowControls.onStateChange((info) => {
      setIsMaximized(info.isMaximized);
    });
  }, []);

  const statusMeta =
    bridgeStatus === 'connected'
      ? { label: 'LIVE · Windows Audio', cls: `${styles.statusText} ${styles.statusLive}`, blink: true }
      : bridgeStatus === 'starting'
        ? { label: 'กำลังเชื่อมต่อระบบเสียง', cls: `${styles.statusText} ${styles.statusWarn}`, blink: false }
        : bridgeStatus === 'restarting'
          ? { label: 'กำลังเชื่อมต่อเสียงใหม่', cls: `${styles.statusText} ${styles.statusWarn}`, blink: true }
          : bridgeStatus === 'error'
            ? { label: 'ระบบเสียงขัดข้อง', cls: `${styles.statusText} ${styles.statusError}`, blink: false }
            : { label: 'ไม่สามารถเชื่อมต่อระบบเสียง', cls: `${styles.statusText} ${styles.statusError}`, blink: false };

  const selectedValue = followDefault ? '' : deviceId;

  return (
    <header className={styles.header}>
      <div className={styles.topRow}>
        <div className={styles.brandZone}>
          <div className={styles.logoMark}>
            <NexMixLogoIcon size={15} />
          </div>
          <span className={styles.brandName}>NexMix Control</span>
          {appVersion && <span className={`tabular-mono ${styles.versionBadge}`}>v{appVersion}</span>}
        </div>

        <div className={styles.centerZone}>
          <span className={`tabular-mono ${styles.clock}`}>{clockText}</span>
          <span className={styles.sep} aria-hidden="true">·</span>
          <span className={statusMeta.cls}>
            <span
              className={`${styles.statusDot} ${statusMeta.blink ? 'live-blink' : ''}`}
              aria-hidden="true"
            />
            {statusMeta.label}
          </span>
          <span className={styles.sep} aria-hidden="true">·</span>
          <div className={styles.devicePickerWrap}>
            <Speaker size={13} color="var(--text-secondary)" aria-hidden="true" />
            <select
              className={styles.deviceSelect}
              value={selectedValue}
              onChange={(e) => selectOutputDevice(e.target.value)}
              aria-label="Select playback output device"
              title={`อุปกรณ์เสียงขาออก: ${deviceName}`}
            >
              <option value="">
                ค่าเริ่มต้น Windows ({deviceName})
              </option>
              {devices.map((dev) => (
                <option key={dev.id} value={dev.id}>
                  {dev.name}{dev.isDefault ? ' (Default)' : ''}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className={styles.rightZone}>
          <div className={styles.winControls} aria-label="Window controls">
            <button
              type="button"
              className={styles.winBtn}
              disabled={!isElectron}
              onClick={() => window.nexmix?.windowControls.minimize()}
              title={isElectron ? 'ย่อหน้าต่าง' : 'ใช้งานได้บน Windows'}
              aria-label="Minimize window"
            >
              <Minus size={14} />
            </button>
            <button
              type="button"
              className={styles.winBtn}
              disabled={!isElectron}
              onClick={() => window.nexmix?.windowControls.toggleMaximize()}
              title={
                isElectron
                  ? isMaximized
                    ? 'คืนขนาดหน้าต่าง'
                    : 'ขยายเต็มจอ'
                  : 'ใช้งานได้บน Windows'
              }
              aria-label={isMaximized ? 'Restore window' : 'Maximize window'}
            >
              <Square size={12} />
            </button>
            <button
              type="button"
              className={`${styles.winBtn} ${styles.winClose}`}
              disabled={!isElectron}
              onClick={() => window.nexmix?.windowControls.close()}
              title={isElectron ? 'ซ่อนไปที่ System Tray' : 'ใช้งานได้บน Windows'}
              aria-label="Hide window to system tray"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      </div>

      <nav className={styles.navRow} aria-label="Primary navigation">
        <div className={styles.navTabs}>
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeView === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveView(id)}
                className={`${styles.navTab} ${active ? styles.navTabActive : ''}`}
                aria-current={active ? 'page' : undefined}
              >
                <Icon size={14} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <div className={styles.navRight}>
          <button
            type="button"
            onClick={toggleMaxView}
            className={`studio-btn ${styles.maxViewBtn} ${maxView ? styles.maxViewActive : ''}`}
            title={maxView ? 'แสดงแผง EQ ด้านบน' : 'ซ่อนแผง EQ เพื่อให้เฟเดอร์เต็มจอ'}
          >
            {maxView ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            <span>Max View</span>
          </button>
        </div>
      </nav>
    </header>
  );
}
