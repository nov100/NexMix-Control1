import { RefreshCw, Sliders, Speaker } from 'lucide-react';
import { useAudioStore, type ThemeId } from '../store';
import styles from './SubViews.module.css';

const THEMES: Array<{ id: ThemeId; name: string; desc: string; swatch: string }> = [
  {
    id: 'aurora',
    name: 'Aurora (ค่าเริ่มต้น)',
    desc: 'น้ำเงินมิดไนต์ · ม่วง & ฟ้าไซแอน',
    swatch: 'linear-gradient(135deg, #0b0e1a 0%, #8b5cf6 52%, #22d3ee 100%)',
  },
  {
    id: 'sunset',
    name: 'Sunset',
    desc: 'พลัมเข้ม · ส้ม & ชมพูมาเจนต้า',
    swatch: 'linear-gradient(135deg, #140c16 0%, #f97316 52%, #ec4899 100%)',
  },
  {
    id: 'emerald',
    name: 'Emerald',
    desc: 'เขียวเข้มสตูดิโอ · มรกต & ฟ้า',
    swatch: 'linear-gradient(135deg, #071311 0%, #10b981 52%, #22d3ee 100%)',
  },
];

const STATUS_LABEL: Record<string, string> = {
  unavailable: 'ไม่สามารถเชื่อมต่อระบบเสียง Windows',
  starting: 'กำลังเชื่อมต่อ...',
  connected: 'เชื่อมต่อแล้ว (Windows Core Audio)',
  restarting: 'กำลังเชื่อมต่อระบบเสียงใหม่...',
  error: 'เกิดข้อผิดพลาด',
};

export function SettingsView() {
  const theme = useAudioStore((s) => s.theme);
  const setTheme = useAudioStore((s) => s.setTheme);
  const appVersion = useAudioStore((s) => s.appVersion);
  const bridgeStatus = useAudioStore((s) => s.bridgeStatus);
  const bridgeError = useAudioStore((s) => s.bridgeError);
  const deviceId = useAudioStore((s) => s.deviceId);
  const deviceName = useAudioStore((s) => s.deviceName);
  const followDefault = useAudioStore((s) => s.followDefault);
  const devices = useAudioStore((s) => s.devices);
  const selectOutputDevice = useAudioStore((s) => s.selectOutputDevice);
  const refreshDevices = useAudioStore((s) => s.refreshDevices);
  const masterVolume = useAudioStore((s) => s.masterVolume);
  const masterMuted = useAudioStore((s) => s.masterMuted);
  const apoStatus = useAudioStore((s) => s.apoStatus);
  const refreshApoStatus = useAudioStore((s) => s.refreshApoStatus);

  const isElectron = typeof window !== 'undefined' && Boolean(window.nexmix?.isElectron);

  const handleRestartBridge = () => {
    if (window.nexmix?.audio) {
      void window.nexmix.audio.restartBridge();
    }
  };

  return (
    <main className={styles.page}>
      <div className={styles.pageHeader}>
        <div>
          <h1 className={styles.pageTitle}>ตั้งค่าระบบ (Settings)</h1>
          <p className={styles.pageDesc}>
            เปลี่ยนธีมสี เลือกอุปกรณ์เสียงขาออก ตรวจสอบการเชื่อมต่อเสียง และสถานะ Equalizer APO
          </p>
        </div>
        {appVersion && (
          <span
            className="tabular-mono"
            style={{
              fontSize: '12px',
              fontWeight: 600,
              color: 'var(--text-secondary)',
              padding: '4px 10px',
              borderRadius: '7px',
              border: '1px solid var(--border)',
              background: 'var(--surface-recessed)',
            }}
          >
            NexMix Control v{appVersion}
          </span>
        )}
      </div>

      {/* Theme Selector */}
      <section className={`studio-panel ${styles.card}`}>
        <div>
          <h2 className={styles.cardTitle}>ธีมหน้าจอ (Themes)</h2>
          <p className={styles.cardHint}>
            เลือกโทนสีได้ 3 แบบ โดยสีสถานะความปลอดภัย MUTE, SOLO, LIVE และ CLIP จะคงเดิมเสมอในทุกธีม
          </p>
        </div>

        <div className={styles.themeGrid}>
          {THEMES.map((item) => {
            const active = theme === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTheme(item.id)}
                className={`${styles.themeCard} ${active ? styles.themeCardActive : ''}`}
                aria-pressed={active}
              >
                <div className={styles.swatchBar} style={{ background: item.swatch }} />
                <div style={{ fontSize: '13px', fontWeight: 700 }}>{item.name}</div>
                <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>{item.desc}</div>
              </button>
            );
          })}
        </div>

        <div className={styles.legendRow}>
          <span className={styles.legendItem}>
            <span className={styles.legendDot} style={{ background: 'var(--color-mute)' }} />
            MUTE (#ef4444)
          </span>
          <span className={styles.legendItem}>
            <span className={styles.legendDot} style={{ background: 'var(--color-solo)' }} />
            SOLO (#fde047)
          </span>
          <span className={styles.legendItem}>
            <span className={styles.legendDot} style={{ background: 'var(--color-live)' }} />
            LIVE (#22c55e)
          </span>
          <span className={styles.legendItem}>
            <span className={styles.legendDot} style={{ background: 'var(--color-clip)' }} />
            CLIP (#ef4444)
          </span>
        </div>
      </section>

      <div className={styles.grid2}>
        {/* AudioBridge & Output Device */}
        <section className={`studio-panel ${styles.card}`}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Speaker size={16} color="var(--accent-b)" />
              <h2 className={styles.cardTitle}>อุปกรณ์เสียงขาออก</h2>
            </div>

            <button
              type="button"
              className="studio-btn"
              disabled={!isElectron}
              onClick={handleRestartBridge}
              title={isElectron ? 'เชื่อมต่อระบบเสียง Windows ใหม่อีกครั้ง' : 'ใช้งานได้บน Windows'}
              style={{
                height: '30px',
                padding: '0 10px',
                fontSize: '12px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <RefreshCw size={13} />
              เชื่อมต่อเสียงใหม่
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label htmlFor="nexmix-output-device" className={styles.infoLabel} style={{ fontSize: '12px' }}>
              อุปกรณ์เสียงขาออกที่ควบคุม (Output Device)
            </label>
            <div className={styles.selectRow}>
              <select
                id="nexmix-output-device"
                className={styles.deviceSelect}
                value={followDefault ? '' : deviceId}
                onChange={(e) => selectOutputDevice(e.target.value)}
              >
                <option value="">ตามค่าเริ่มต้น Windows ({deviceName})</option>
                {devices.map((dev) => (
                  <option key={dev.id} value={dev.id}>
                    {dev.name}{dev.isDefault ? ' (Default)' : ''}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="studio-btn"
                onClick={refreshDevices}
                title="รีเฟรชรายการอุปกรณ์เสียงขาออก"
                style={{
                  height: '34px',
                  padding: '0 10px',
                  fontSize: '12px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  flexShrink: 0,
                }}
              >
                <RefreshCw size={13} />
                รีเฟรช
              </button>
            </div>
          </div>

          <div className={styles.infoRow}>
            <span className={styles.infoLabel}>สถานะการทำงาน</span>
            <span className={styles.infoValue}>{STATUS_LABEL[bridgeStatus] ?? bridgeStatus}</span>
          </div>

          <div className={styles.infoRow}>
            <span className={styles.infoLabel}>อุปกรณ์ที่กำลังเชื่อมต่อ</span>
            <span className={styles.infoValue}>{deviceName}</span>
          </div>

          <div className={styles.infoRow}>
            <span className={styles.infoLabel}>ระดับเสียง Master ปัจจุบัน</span>
            <span className={`tabular-mono ${styles.infoValue}`}>
              {Math.round(masterVolume * 100)}% {masterMuted ? '(ปิดเสียงอยู่)' : ''}
            </span>
          </div>

          {bridgeError && <div className={styles.errorBox}>{bridgeError}</div>}

          <p className={styles.cardHint}>
            หากอุปกรณ์ที่เลือกถูกถอดสายหรือปิดการใช้งาน ระบบจะสลับกลับไปยังอุปกรณ์เริ่มต้นของ Windows ให้อัตโนมัติ
          </p>
        </section>

        {/* Equalizer APO Status */}
        <section className={`studio-panel ${styles.card}`}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Sliders size={16} color="var(--mod-eq)" />
              <h2 className={styles.cardTitle}>สถานะ Equalizer APO</h2>
            </div>

            <button
              type="button"
              className="studio-btn"
              disabled={!isElectron}
              onClick={() => refreshApoStatus(true)}
              title={isElectron ? 'ตรวจหาโฟลเดอร์ Equalizer APO และสถานะไฟล์อีกครั้ง' : 'ใช้งานได้บน Windows'}
              style={{
                height: '30px',
                padding: '0 10px',
                fontSize: '12px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <RefreshCw size={13} />
              ตรวจหาใหม่
            </button>
          </div>

          <div className={styles.infoRow}>
            <span className={styles.infoLabel}>สถานะการติดตั้ง</span>
            <span
              className={styles.infoValue}
              style={{
                color: !isElectron
                  ? 'var(--text-secondary)'
                  : apoStatus.installed
                    ? 'var(--color-live)'
                    : 'var(--color-connecting)',
              }}
            >
              {!isElectron
                ? 'ไม่สามารถตรวจหาได้บนระบบนี้'
                : apoStatus.installed
                  ? 'ติดตั้งแล้ว · พร้อมใช้งาน'
                  : 'ไม่พบ Equalizer APO'}
            </span>
          </div>

          {apoStatus.configDir && (
            <div className={styles.infoRow}>
              <span className={styles.infoLabel}>โฟลเดอร์ Config</span>
              <span className={`tabular-mono ${styles.infoValue}`} style={{ fontSize: '11px' }}>
                {apoStatus.configDir}
              </span>
            </div>
          )}

          {apoStatus.installed && (
            <>
              <div className={styles.infoRow}>
                <span className={styles.infoLabel}>Include: nexmix.txt ใน config.txt</span>
                <span className={styles.infoValue}>
                  {apoStatus.hasIncludeLine ? 'เพิ่มไว้แล้ว' : 'จะเพิ่มอัตโนมัติเมื่อปรับ EQ'}
                </span>
              </div>

              <div className={styles.infoRow}>
                <span className={styles.infoLabel}>ไฟล์สำรอง config.txt เดิม</span>
                <span className={styles.infoValue}>
                  {apoStatus.hasBackup ? 'สำรองไว้แล้ว (config.nexmix.backup.txt)' : 'จะสำรองอัตโนมัติก่อนแก้ไข'}
                </span>
              </div>
            </>
          )}

          {apoStatus.error && <div className={styles.errorBox}>{apoStatus.error}</div>}

          <p className={styles.cardHint}>
            EQ มีผลกับเสียงทั้งอุปกรณ์ ไม่ใช่แยกรายโปรแกรม — NexMix จะสำรอง config.txt เดิมก่อนแก้เสมอ
            เพิ่มบรรทัด Include: nexmix.txt ครั้งเดียว และไม่ลบค่าปรับเดิมของคุณ
          </p>

          {!apoStatus.installed && (
            <ol className={styles.stepsList}>
              <li>ดาวน์โหลด Equalizer APO (Windows 64-bit) จาก sourceforge.net/projects/equalizerapo</li>
              <li>ติดตั้งและเลือกอุปกรณ์เสียงขาออกที่ต้องการปรับ EQ ใน Configurator</li>
              <li>รีสตาร์ท Windows 1 ครั้ง แล้วกดปุ่ม &quot;ตรวจหาใหม่&quot; ด้านบน</li>
            </ol>
          )}
        </section>
      </div>
    </main>
  );
}
