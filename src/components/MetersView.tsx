import { AppWindow, Volume2 } from 'lucide-react';
import { getAppAccentColor, useAudioStore } from '../store';
import { Meter } from './Meter';
import styles from './SubViews.module.css';

export function MetersView() {
  const masterVolume = useAudioStore((s) => s.masterVolume);
  const masterMuted = useAudioStore((s) => s.masterMuted);
  const deviceName = useAudioStore((s) => s.deviceName);
  const bridgeStatus = useAudioStore((s) => s.bridgeStatus);
  const bridgeError = useAudioStore((s) => s.bridgeError);
  const sessions = useAudioStore((s) => s.sessions);

  const isAudioUnavailable = bridgeStatus === 'unavailable' || bridgeStatus === 'error';

  return (
    <main className={styles.page}>
      <div className={styles.pageHeader}>
        <div>
          <h1 className={styles.pageTitle}>มิเตอร์วัดระดับเสียง (Meters)</h1>
          <p className={styles.pageDesc}>
            {isAudioUnavailable
              ? (bridgeError ?? 'ไม่สามารถเชื่อมต่อระบบเสียง Windows ได้')
              : `มิเตอร์ L/R Peak จาก Windows Core Audio · Master: ${deviceName}`}
          </p>
        </div>
      </div>

      <div className={styles.meterLayout}>
        <section className={styles.meterMasterCard} aria-label="Windows Master L/R meter">
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
              WINDOWS MASTER
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '2px' }}>
              {masterMuted ? 'MUTED' : `${Math.round(masterVolume * 100)}%`} · L / R Peak
            </div>
          </div>

          <div className={styles.meterCellCanvas}>
            <Meter kind="main" width={72} />
          </div>

          <div style={{ fontSize: '11px', color: 'var(--text-muted)', textAlign: 'center' }}>
            {deviceName}
          </div>
        </section>

        <section className={`studio-panel ${styles.card}`}>
          <div>
            <h2 className={styles.cardTitle}>มิเตอร์เสียงรายโปรแกรม (Per-App Peak)</h2>
            <p className={styles.cardHint} style={{ marginTop: '4px' }}>
              แสดงระดับ Peak แยกตามโปรแกรมจากทุกอุปกรณ์เสียงขาออกที่เปิดใช้งาน
            </p>
          </div>

          {sessions.length === 0 ? (
            <div className={styles.emptyMetersBox}>
              {isAudioUnavailable
                ? (bridgeError ?? 'ไม่สามารถเชื่อมต่อระบบเสียง Windows ได้')
                : 'ไม่พบโปรแกรมที่เปิดเสียงในขณะนี้'}
            </div>
          ) : (
            <div className={styles.meterAppsGrid} style={{ flex: 1 }}>
              {sessions.map((app) => {
                const accent = getAppAccentColor(app.id, app.isSystem);
                const appMasterVolume = Number.isFinite(app.deviceMasterVolume)
                  ? app.deviceMasterVolume
                  : masterVolume;
                const effectivePct =
                  appMasterVolume > 0
                    ? Math.round(Math.max(0, Math.min(1, app.volume * appMasterVolume)) * 100)
                    : 0;
                const appDeviceLabel = app.actualDeviceName || deviceName;
                const statusTooltip = app.deviceMasterMuted
                  ? `${app.name} · อุปกรณ์: ${appDeviceLabel} (อุปกรณ์ถูกปิดเสียง)`
                  : `${app.name} · อุปกรณ์: ${appDeviceLabel} (Master ${Math.round(appMasterVolume * 100)}%)`;

                return (
                  <div
                    key={app.id}
                    className={`${styles.meterCell} ${app.muted ? styles.meterCellMuted : ''}`}
                    title={statusTooltip}
                  >
                    <div className={styles.meterAppIcon}>
                      {app.icon ? (
                        <img
                          src={app.icon}
                          alt=""
                          className={styles.meterAppIconImg}
                          draggable={false}
                        />
                      ) : app.isSystem ? (
                        <Volume2 size={14} color={accent} />
                      ) : (
                        <AppWindow size={14} color={accent} />
                      )}
                    </div>
                    <span className={styles.meterStripName}>{app.name}</span>
                    <div className={styles.meterCellCanvas} style={{ minHeight: '140px' }}>
                      <Meter kind="app" appId={app.id} width={22} />
                    </div>
                    <span
                      className="tabular-mono"
                      style={{
                        fontSize: '11px',
                        color: app.muted ? 'var(--color-mute)' : 'var(--text-secondary)',
                      }}
                    >
                      {app.muted ? 'MUTED' : `${effectivePct}%`}
                    </span>
                    <span
                      style={{
                        fontSize: '9px',
                        color: 'var(--text-muted)',
                        maxWidth: '100%',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                      title={appDeviceLabel}
                    >
                      {appDeviceLabel}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
