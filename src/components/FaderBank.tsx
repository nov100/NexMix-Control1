import { useEffect, useState } from 'react';
import { AlertTriangle, AppWindow, RefreshCw, RotateCcw, Volume2, X } from 'lucide-react';
import { audioMeterHub } from '../audio/meterHub';
import { getAppAccentColor, useAudioStore } from '../store';
import { Fader } from './Fader';
import { Meter } from './Meter';
import styles from './FaderBank.module.css';

/**
 * Lower mixer console:
 * - Left: Real horizontal-scrolling Windows per-app audio session channels
 *   across all active output devices, with a per-channel output selector row
 *   ("เสียงออกที่") aligned above each strip and scrolling horizontally with it.
 * - Right (pinned): Active Windows Master Output channel.
 */
export function FaderBank() {
  const sessions = useAudioStore((s) => s.sessions);
  const devices = useAudioStore((s) => s.devices);
  const soloedAppIds = useAudioStore((s) => s.soloedAppIds);
  const setAppVolume = useAudioStore((s) => s.setAppVolume);
  const toggleAppMute = useAudioStore((s) => s.toggleAppMute);
  const toggleAppSolo = useAudioStore((s) => s.toggleAppSolo);
  const clearAllSolo = useAudioStore((s) => s.clearAllSolo);
  const setDraggingApp = useAudioStore((s) => s.setDraggingApp);
  const refreshSessions = useAudioStore((s) => s.refreshSessions);

  const routingPendingIds = useAudioStore((s) => s.routingPendingIds);
  const clearingAllRoutes = useAudioStore((s) => s.clearingAllRoutes);
  const routingError = useAudioStore((s) => s.routingError);
  const setAppOutputDevice = useAudioStore((s) => s.setAppOutputDevice);
  const clearAllAppOutputDevices = useAudioStore((s) => s.clearAllAppOutputDevices);
  const clearRoutingError = useAudioStore((s) => s.clearRoutingError);

  const masterVolume = useAudioStore((s) => s.masterVolume);
  const masterMuted = useAudioStore((s) => s.masterMuted);
  const setMasterVolume = useAudioStore((s) => s.setMasterVolume);
  const toggleMasterMute = useAudioStore((s) => s.toggleMasterMute);
  const setDraggingMaster = useAudioStore((s) => s.setDraggingMaster);
  const bridgeStatus = useAudioStore((s) => s.bridgeStatus);
  const bridgeError = useAudioStore((s) => s.bridgeError);

  const [masterClip, setMasterClip] = useState(false);

  // Sample Master peak hold state lightly for the CLIP LED without spamming React renders
  useEffect(() => {
    const timer = setInterval(() => {
      const s = useAudioStore.getState();
      const frame = audioMeterHub.sample(s.masterMuted, performance.now());
      const nextClip = frame.peakL > 0.96 || frame.peakR > 0.96;
      setMasterClip((prev) => (prev === nextClip ? prev : nextClip));
    }, 120);
    return () => clearInterval(timer);
  }, []);

  const masterPct = Math.round(masterVolume * 100);
  const activeCount = sessions.filter((s) => s.isActive).length;
  const isAudioUnavailable = bridgeStatus === 'unavailable' || bridgeStatus === 'error';

  return (
    <section className={styles.bankContainer} aria-label="Windows Audio Mixer">
      {/* Left: Real Per-App Audio Sessions */}
      <div className={styles.appsArea}>
        <div className={styles.appsBanner}>
          <div className={styles.appsBannerLeft}>
            <span className={styles.appsBannerTitle}>
              Per-App Channels · ช่องเสียงรายโปรแกรม
            </span>
            <span className={styles.appsCount}>
              {isAudioUnavailable
                ? '(ไม่ได้เชื่อมต่อระบบเสียง)'
                : `(${sessions.length} โปรแกรม · กำลังเล่นเสียง ${activeCount} · เลือก "เสียงออกที่" เหนือช่อง)`}
            </span>
          </div>

          <div className={styles.appsBannerActions}>
            {soloedAppIds.length > 0 && (
              <button
                type="button"
                className={styles.clearSoloBtn}
                onClick={clearAllSolo}
                title="ยกเลิก Solo ทั้งหมดและคืนค่าปิดเสียงเดิม"
              >
                Clear Solo ({soloedAppIds.length})
              </button>
            )}
            <button
              type="button"
              className={styles.resetRoutesBtn}
              disabled={isAudioUnavailable || clearingAllRoutes}
              onClick={() => {
                void clearAllAppOutputDevices();
              }}
              title="คืนค่าอุปกรณ์เสียงออกของทุกโปรแกรมกลับเป็นค่าเริ่มต้นของระบบ"
            >
              <RotateCcw size={11} />
              {clearingAllRoutes ? 'กำลังคืนค่า...' : 'คืนทุกโปรแกรมเป็นค่าเริ่มต้น'}
            </button>
            <button
              type="button"
              className={styles.refreshAppsBtn}
              onClick={refreshSessions}
              title="รีเฟรชรายชื่อโปรแกรมที่เปิดเสียงอยู่"
            >
              <RefreshCw size={11} />
              รีเฟรช
            </button>
          </div>
        </div>

        {routingError && (
          <div className={styles.routingAlert} role="alert">
            <div className={styles.routingAlertText}>
              <AlertTriangle size={13} className={styles.routingAlertIcon} />
              <span>{routingError}</span>
            </div>
            <button
              type="button"
              className={styles.routingAlertClose}
              onClick={clearRoutingError}
              aria-label="ปิดข้อความแจ้งเตือน"
              title="ปิดข้อความแจ้งเตือน"
            >
              <X size={12} />
            </button>
          </div>
        )}

        <div className={styles.appsScroll}>
          {sessions.length === 0 ? (
            <div className={styles.emptyState}>
              {isAudioUnavailable ? (
                <>
                  <strong>ไม่สามารถเชื่อมต่อระบบเสียง Windows ได้</strong>
                  <span className={styles.emptyStateSub}>
                    {bridgeError ?? 'กรุณาตรวจสอบอุปกรณ์เสียงขาออก หรือกดรีเฟรชเพื่อเชื่อมต่อใหม่อีกครั้ง'}
                  </span>
                </>
              ) : (
                <>
                  <strong>ไม่พบโปรแกรมที่เปิดเสียงในขณะนี้</strong>
                  <span className={styles.emptyStateSub}>
                    เมื่อเปิดเพลง วิดีโอ หรือเกม ช่องเสียงของโปรแกรมจะปรากฏขึ้นโดยอัตโนมัติ
                  </span>
                </>
              )}
            </div>
          ) : (
            sessions.map((app) => {
              const accent = getAppAccentColor(app.id, app.isSystem);
              const isSoloed = soloedAppIds.includes(app.id);

              // Per-app % and fader position scale against the Master volume of the device that app uses
              const appMasterVolume = Number.isFinite(app.deviceMasterVolume)
                ? app.deviceMasterVolume
                : masterVolume;
              const isAppMasterZero = appMasterVolume <= 0;
              const effectiveAppVolume = isAppMasterZero
                ? 0
                : Math.max(0, Math.min(1, app.volume * appMasterVolume));
              const appPct = Math.round(effectiveAppVolume * 100);

              const persistedDeviceId = app.outputDeviceId ?? '';
              const matchedPersistedDevice = persistedDeviceId
                ? devices.find((d) => d.id.toLowerCase() === persistedDeviceId.toLowerCase())
                : undefined;
              const routeTooltip = persistedDeviceId
                ? (matchedPersistedDevice?.name ?? (app.actualDeviceName || persistedDeviceId))
                : `ค่าเริ่มต้นของระบบ (${app.actualDeviceName || 'อุปกรณ์เริ่มต้น'})`;
              const isRoutingBusy = Boolean(routingPendingIds[app.id]) || clearingAllRoutes;

              return (
                <div key={app.id} className={styles.stripColumn}>
                  {app.canSwitchOutput ? (
                    <div className={styles.routeRow}>
                      <select
                        className={styles.routeSelect}
                        value={persistedDeviceId}
                        disabled={isAudioUnavailable || isRoutingBusy}
                        onChange={(e) => {
                          void setAppOutputDevice(app.id, e.target.value);
                        }}
                        aria-label={`เสียงออกที่ของ ${app.name}`}
                        title={`เสียงออกที่: ${routeTooltip}`}
                      >
                        <option value="">ค่าเริ่มต้นของระบบ</option>
                        {persistedDeviceId && !matchedPersistedDevice && (
                          <option value={persistedDeviceId}>
                            {app.actualDeviceName || 'อุปกรณ์ที่ตั้งไว้'}
                          </option>
                        )}
                        {devices.map((dev) => (
                          <option key={dev.id} value={dev.id}>
                            {dev.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div className={styles.routeSpacer} aria-hidden="true" />
                  )}

                  <div
                    className={`${styles.strip} ${!app.isActive ? styles.stripInactive : ''} ${isSoloed ? styles.stripSoloed : ''}`}
                  >
                    <div
                      className={styles.stripHeader}
                      style={{ borderTop: `2px solid ${accent}` }}
                      title={`${app.name}${app.actualDeviceName ? `\nอุปกรณ์: ${app.actualDeviceName}` : ''}`}
                    >
                      <div className={styles.appIconBox}>
                        {app.icon ? (
                          <img
                            src={app.icon}
                            alt=""
                            className={styles.appIconImg}
                            draggable={false}
                          />
                        ) : app.isSystem ? (
                          <Volume2 size={15} color={accent} />
                        ) : (
                          <AppWindow size={15} color={accent} />
                        )}
                      </div>
                      <div className={styles.appTitleWrap}>
                        <span className={styles.appStateRow}>
                          <span className={app.isActive ? styles.activeDot : styles.inactiveDot} />
                          {app.isActive ? 'LIVE' : 'IDLE'}
                        </span>
                        <span className={styles.stripName}>{app.name}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      className={`${styles.muteBtn} ${app.muted ? styles.muteActive : ''}`}
                      onClick={() => toggleAppMute(app.id)}
                      aria-pressed={app.muted}
                      aria-label={`${app.muted ? 'Unmute' : 'Mute'} ${app.name}`}
                      title={app.muted ? `ยกเลิกปิดเสียง ${app.name}` : `ปิดเสียง ${app.name}`}
                    >
                      {app.muted ? 'MUTED' : 'MUTE'}
                    </button>

                    <div
                      className={`tabular-mono ${styles.pctReadout}`}
                      title={
                        app.deviceMasterMuted
                          ? `${app.actualDeviceName || 'อุปกรณ์ปลายทาง'} ถูกปิดเสียง (Master ${Math.round(appMasterVolume * 100)}%)`
                          : `คิดจาก Master ของ ${app.actualDeviceName || 'อุปกรณ์ปลายทาง'} (${Math.round(appMasterVolume * 100)}%)`
                      }
                    >
                      {appPct}%
                    </div>

                    <div className={styles.faderMeterArea}>
                      <Fader
                        value={effectiveAppVolume}
                        color={accent}
                        defaultValue={appMasterVolume * 0.5}
                        disabled={isAppMasterZero}
                        onChange={(next) => {
                          if (appMasterVolume <= 0) return;
                          setAppVolume(app.id, Math.max(0, Math.min(1, next / appMasterVolume)));
                        }}
                        onDragStateChange={(dragging) => setDraggingApp(app.id, dragging)}
                        ariaLabel={`${app.name} volume`}
                      />
                      <div className={styles.meterCol}>
                        <span className={styles.clipDot}>PK</span>
                        <Meter kind="app" appId={app.id} width={14} />
                      </div>
                    </div>

                    <button
                      type="button"
                      className={`${styles.soloBtn} ${isSoloed ? styles.soloActive : ''}`}
                      onClick={() => toggleAppSolo(app.id)}
                      aria-pressed={isSoloed}
                      aria-label={`${isSoloed ? 'Unsolo' : 'Solo'} ${app.name}`}
                      title={
                        isSoloed
                          ? `ยกเลิก Solo ของ ${app.name}`
                          : `ฟังเฉพาะ ${app.name} (ปิดเสียงโปรแกรมอื่นชั่วคราว)`
                      }
                    >
                      {isSoloed ? 'SOLO ON' : 'SOLO'}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Right (Pinned): Active Windows Master Output */}
      <div className={`${styles.strip} ${styles.masterStrip}`} aria-label="Windows Master Output">
        <div className={styles.masterHeader}>
          <span className={styles.stripSub}>WINDOWS</span>
          <span className={styles.stripName}>MASTER</span>
        </div>

        <button
          type="button"
          className={`${styles.muteBtn} ${masterMuted ? styles.muteActive : ''}`}
          onClick={toggleMasterMute}
          aria-pressed={masterMuted}
          aria-label={masterMuted ? 'Unmute Windows Master' : 'Mute Windows Master'}
          title={masterMuted ? 'ยกเลิกปิดเสียงหลัก (Unmute)' : 'ปิดเสียงหลัก Windows (Mute)'}
        >
          {masterMuted ? 'MUTED' : 'MUTE'}
        </button>

        <div className={`tabular-mono ${styles.pctReadout}`} aria-live="polite">
          {masterPct}%
        </div>

        <div className={styles.faderMeterArea}>
          <Fader
            value={masterVolume}
            color="var(--accent-b)"
            defaultValue={0.5}
            onChange={setMasterVolume}
            onDragStateChange={setDraggingMaster}
            ariaLabel="Windows Master Volume"
          />
          <div className={styles.meterCol}>
            <span className={`${styles.clipDot} ${masterClip ? styles.clipActive : ''}`}>CLIP</span>
            <Meter kind="main" width={26} />
          </div>
        </div>

        <div className={styles.masterFooterSlot}>
          <span className={styles.masterFooterTitle}>MASTER</span>
          <span className={styles.masterFooterSub}>LR OUT</span>
        </div>
      </div>
    </section>
  );
}
