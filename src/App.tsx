import { useEffect, useState } from 'react';
import { audioMeterHub } from './audio/meterHub';
import { visualizerHub } from './audio/visualizerHub';
import { EqPanel } from './components/EqPanel';
import { FaderBank } from './components/FaderBank';
import { MetersView } from './components/MetersView';
import { ProfilesView } from './components/ProfilesView';
import { SettingsView } from './components/SettingsView';
import { SplashScreen } from './components/SplashScreen';
import { TopBar } from './components/TopBar';
import { VisualizerView } from './components/VisualizerView';
import { useAudioStore } from './store';
import styles from './App.module.css';

export default function App() {
  const theme = useAudioStore((s) => s.theme);
  const activeView = useAudioStore((s) => s.activeView);
  const maxView = useAudioStore((s) => s.maxView);
  const setBridgeStatus = useAudioStore((s) => s.setBridgeStatus);
  const applyMasterFromBridge = useAudioStore((s) => s.applyMasterFromBridge);
  const applyDevicesFromBridge = useAudioStore((s) => s.applyDevicesFromBridge);
  const applySessionsFromBridge = useAudioStore((s) => s.applySessionsFromBridge);
  const setApoStatus = useAudioStore((s) => s.setApoStatus);
  const setAppVersion = useAudioStore((s) => s.setAppVersion);
  const setVisualizerStatus = useAudioStore((s) => s.setVisualizerStatus);
  const [showSplash, setShowSplash] = useState(true);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    const getVersion = window.nexmix?.getVersion;
    if (!getVersion) return;
    let active = true;
    void getVersion().then((ver) => {
      if (active && ver) setAppVersion(ver);
    });
    return () => {
      active = false;
    };
  }, [setAppVersion]);

  // Connect Electron IPC listeners for Windows Core Audio
  useEffect(() => {
    const bridge = window.nexmix?.audio;
    if (!bridge) return;

    let active = true;

    void bridge.getState().then((snapshot) => {
      if (!active) return;
      setBridgeStatus(snapshot.status, snapshot.error);
      if (snapshot.master) {
        applyMasterFromBridge(snapshot.master);
      }
      if (snapshot.devices) {
        applyDevicesFromBridge(snapshot.devices);
      }
      if (snapshot.sessions) {
        applySessionsFromBridge(snapshot.sessions);
      }
    });

    const offStatus = bridge.onStatus((info) => {
      setBridgeStatus(info.status, info.error, info.attempts ?? 0);
    });

    const offMaster = bridge.onMaster((payload) => {
      applyMasterFromBridge(payload);
    });

    const offDevices = bridge.onDevices((payload) => {
      applyDevicesFromBridge(payload);
    });

    const offSessions = bridge.onSessions((sessions) => {
      applySessionsFromBridge(sessions);
    });

    const offMeter = bridge.onMeter((payload) => {
      audioMeterHub.pushLiveMeter(payload.left, payload.right, payload.apps);
    });

    const offError = bridge.onError((payload) => {
      setBridgeStatus('error', payload.message);
    });

    return () => {
      active = false;
      offStatus();
      offMaster();
      offDevices();
      offSessions();
      offMeter();
      offError();
    };
  }, [setBridgeStatus, applyMasterFromBridge, applyDevicesFromBridge, applySessionsFromBridge]);

  // Connect real WASAPI loopback visualizer IPC listeners (stays idle unless page starts capture)
  useEffect(() => {
    const visApi = window.nexmix?.visualizer;
    if (!visApi) return;

    const offData = visApi.onData((payload) => {
      visualizerHub.pushFrame(payload.bands, payload.waveform, payload.left, payload.right);
    });

    const offStatus = visApi.onStatus((status) => {
      setVisualizerStatus(status);
    });

    return () => {
      offData();
      offStatus();
    };
  }, [setVisualizerStatus]);

  // Check Equalizer APO installation & load saved nexmix.txt on startup (without modifying files)
  useEffect(() => {
    const eqApi = window.nexmix?.eq;
    if (!eqApi) return;

    let active = true;
    void eqApi.getStatus().then((status) => {
      if (!active) return;
      setApoStatus(status, true);
    });

    return () => {
      active = false;
    };
  }, [setApoStatus]);

  return (
    <div className={styles.shell}>
      {showSplash && <SplashScreen onDone={() => setShowSplash(false)} />}

      <TopBar />

      {activeView === 'mixer' && (
        <main className={styles.mixerLayout}>
          {!maxView && (
            <div className={styles.editorRow}>
              <EqPanel />
            </div>
          )}
          <div className={`${styles.faderRow} ${maxView ? styles.faderRowFull : ''}`}>
            <FaderBank />
          </div>
        </main>
      )}

      {activeView === 'profiles' && <ProfilesView />}
      {activeView === 'meters' && <MetersView />}
      {activeView === 'settings' && <SettingsView />}
      {activeView === 'visualizer' && <VisualizerView />}
    </div>
  );
}
