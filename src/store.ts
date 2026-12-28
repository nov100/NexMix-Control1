import { create } from 'zustand';
import {
  calcAutoPreamp,
  createInitialEqState,
  EQ_PRESETS,
  type EqBand,
  type EqState,
} from './audio/eq';
import type {
  ApoStatusInfo,
  AppSessionInfo,
  BridgeStatus,
  DeviceListPayload,
  OutputDeviceInfo,
} from './types/electron';

export type AppView = 'mixer' | 'profiles' | 'meters' | 'settings' | 'visualizer';
export type ThemeId = 'aurora' | 'sunset' | 'emerald';
export type EqPresetId = 'flat' | 'bass' | 'vocal';

export type VisualizerStyle =
  | 'spectrum-bars'
  | 'spectrum-wave'
  | 'circular'
  | 'particle-ring'
  | 'waveform'
  | 'spectrum-3d'
  | 'particle-wave'
  | 'vu-meter';

export type VisualizerColorScheme = 'rainbow' | 'cyan-purple' | 'orange-red' | 'green';
export type VisualizerTheme = 'neon' | 'soft' | 'minimal';

export interface VisualizerPrefs {
  style: VisualizerStyle;
  colorScheme: VisualizerColorScheme;
  visTheme: VisualizerTheme;
  sensitivity: number; // 0..100
  smoothing: number; // 0..100
  enabled: boolean;
  panelOpen: boolean;
}

const STORAGE_THEME_KEY = 'nexmix.theme';
const STORAGE_VISUALIZER_KEY = 'nexmix.visualizer';

const DEFAULT_VISUALIZER_PREFS: VisualizerPrefs = {
  style: 'spectrum-bars',
  colorScheme: 'rainbow',
  visTheme: 'neon',
  sensitivity: 70,
  smoothing: 60,
  enabled: true,
  panelOpen: true,
};

const VALID_VIS_STYLES = new Set<VisualizerStyle>([
  'spectrum-bars',
  'spectrum-wave',
  'circular',
  'particle-ring',
  'waveform',
  'spectrum-3d',
  'particle-wave',
  'vu-meter',
]);

function loadSavedTheme(): ThemeId {
  try {
    const val = localStorage.getItem(STORAGE_THEME_KEY);
    if (val === 'aurora' || val === 'sunset' || val === 'emerald') return val;
  } catch {
    // Ignore storage errors
  }
  return 'aurora';
}

function loadSavedVisualizerPrefs(): VisualizerPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_VISUALIZER_KEY);
    if (!raw) return DEFAULT_VISUALIZER_PREFS;
    const parsed = JSON.parse(raw) as Partial<VisualizerPrefs>;
    const style =
      parsed.style && VALID_VIS_STYLES.has(parsed.style) && parsed.style === 'spectrum-bars'
        ? parsed.style
        : 'spectrum-bars';
    const colorScheme: VisualizerColorScheme =
      parsed.colorScheme === 'rainbow' ||
      parsed.colorScheme === 'cyan-purple' ||
      parsed.colorScheme === 'orange-red' ||
      parsed.colorScheme === 'green'
        ? parsed.colorScheme
        : DEFAULT_VISUALIZER_PREFS.colorScheme;
    const visTheme: VisualizerTheme =
      parsed.visTheme === 'neon' || parsed.visTheme === 'soft' || parsed.visTheme === 'minimal'
        ? parsed.visTheme
        : DEFAULT_VISUALIZER_PREFS.visTheme;
    const sensitivity =
      typeof parsed.sensitivity === 'number' && Number.isFinite(parsed.sensitivity)
        ? Math.max(0, Math.min(100, Math.round(parsed.sensitivity)))
        : DEFAULT_VISUALIZER_PREFS.sensitivity;
    const smoothing =
      typeof parsed.smoothing === 'number' && Number.isFinite(parsed.smoothing)
        ? Math.max(0, Math.min(100, Math.round(parsed.smoothing)))
        : DEFAULT_VISUALIZER_PREFS.smoothing;
    return {
      style,
      colorScheme,
      visTheme,
      sensitivity,
      smoothing,
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_VISUALIZER_PREFS.enabled,
      panelOpen:
        typeof parsed.panelOpen === 'boolean' ? parsed.panelOpen : DEFAULT_VISUALIZER_PREFS.panelOpen,
    };
  } catch {
    return DEFAULT_VISUALIZER_PREFS;
  }
}

function persistVisualizerPrefs(prefs: VisualizerPrefs): void {
  try {
    localStorage.setItem(STORAGE_VISUALIZER_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const clamp01 = (v: number) => clamp(v, 0, 1);

const isElectronEnv = typeof window !== 'undefined' && Boolean(window.nexmix?.isElectron);

const INITIAL_APO_STATUS: ApoStatusInfo = {
  installed: false,
  configDir: null,
  configFile: null,
  nexmixFile: null,
  backupFile: null,
  hasIncludeLine: false,
  hasBackup: false,
  hasNexmixFile: false,
  permissionDenied: false,
  error: null,
  lastAppliedAt: null,
  savedEq: null,
};

const APP_COLORS = ['#38bdf8', '#a855f7', '#f97316', '#2dd4bf', '#f472b6', '#60a5fa', '#fbbf24'];

export function getAppAccentColor(id: string, isSystem: boolean): string {
  if (isSystem) return '#94a3b8';
  let sum = 0;
  for (let i = 0; i < id.length; i++) {
    sum = (sum * 31 + id.charCodeAt(i)) >>> 0;
  }
  return APP_COLORS[sum % APP_COLORS.length];
}

let eqApplyTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleApoWrite(
  eq: EqState,
  flushNow: boolean,
  onStatus: (status: ApoStatusInfo) => void
): void {
  if (!window.nexmix?.eq) return;

  if (eqApplyTimer) {
    clearTimeout(eqApplyTimer);
    eqApplyTimer = null;
  }

  const run = () => {
    eqApplyTimer = null;
    void window.nexmix?.eq.apply(eq).then((nextStatus) => {
      onStatus(nextStatus);
    });
  };

  if (flushNow) {
    run();
  } else {
    eqApplyTimer = setTimeout(run, 80);
  }
}

export interface ProfileAppSetting {
  name: string;
  volume: number; // 0..1
  muted: boolean;
}

export interface ProfileSnapshot {
  masterVolume: number; // 0..1
  masterMuted: boolean;
  eq: EqState;
  apps?: ProfileAppSetting[];
}

export interface ApplyProfileResult {
  matchedApps: number;
  skippedApps: number;
}

export interface AudioStoreState {
  activeView: AppView;
  maxView: boolean;
  theme: ThemeId;
  appVersion: string;

  // Windows Core Audio state
  bridgeStatus: BridgeStatus;
  bridgeError: string | null;
  bridgeRestartAttempts: number;

  // Master output
  masterVolume: number; // 0..1 (0%..100%)
  masterMuted: boolean;
  deviceId: string;
  deviceName: string;
  followDefault: boolean;
  isDraggingMaster: boolean;

  // Output devices
  devices: OutputDeviceInfo[];

  // Per-app audio sessions & Solo state
  sessions: AppSessionInfo[];
  draggingAppIds: Record<string, boolean>;
  soloedAppIds: string[];
  preSoloMuteMap: Record<string, boolean> | null;

  // Per-app output routing state
  routingPendingIds: Record<string, boolean>;
  clearingAllRoutes: boolean;
  routingError: string | null;

  // Equalizer APO state
  eq: EqState;
  apoStatus: ApoStatusInfo;

  // Audio Visualizer state
  visualizer: VisualizerPrefs;
  visualizerRunning: boolean;
  visualizerFullscreen: boolean;
  visualizerCaptureActive: boolean;
  visualizerDeviceName: string;
  visualizerError: string | null;

  // Navigation, Version & Theme actions
  setActiveView: (view: AppView) => void;
  toggleMaxView: () => void;
  setTheme: (theme: ThemeId) => void;
  setAppVersion: (version: string) => void;

  // Bridge sync actions
  setBridgeStatus: (status: BridgeStatus, error?: string | null, attempts?: number) => void;
  applyMasterFromBridge: (payload: {
    volume: number;
    muted: boolean;
    deviceId: string;
    deviceName: string;
    followDefault?: boolean;
  }) => void;
  applyDevicesFromBridge: (payload: DeviceListPayload) => void;
  applySessionsFromBridge: (sessions: AppSessionInfo[]) => void;

  // Master controls
  setDraggingMaster: (dragging: boolean) => void;
  setMasterVolume: (volume: number) => void;
  toggleMasterMute: () => void;

  // Device controls
  selectOutputDevice: (deviceId: string) => void; // '' = follow Windows Default
  refreshDevices: () => void;

  // Per-app controls
  setDraggingApp: (id: string, dragging: boolean) => void;
  setAppVolume: (id: string, volume: number) => void;
  toggleAppMute: (id: string) => void;
  toggleAppSolo: (id: string) => void;
  clearAllSolo: () => void;
  refreshSessions: () => void;

  // Per-app output routing controls
  setAppOutputDevice: (id: string, deviceId: string) => Promise<void>;
  clearAllAppOutputDevices: () => Promise<void>;
  clearRoutingError: () => void;

  // Equalizer APO actions
  setApoStatus: (status: ApoStatusInfo, hydrateEq?: boolean) => void;
  refreshApoStatus: (hydrateEq?: boolean) => void;
  setEqBand: (index: number, patch: Partial<Pick<EqBand, 'freq' | 'gain' | 'q'>>, flush?: boolean) => void;
  flushEqToApo: () => void;
  applyEqPreset: (preset: EqPresetId) => void;
  toggleEqBypass: () => void;
  resetEq: () => void;

  // Profile apply action
  applyProfileSnapshot: (snapshot: ProfileSnapshot) => ApplyProfileResult;

  // Audio Visualizer actions
  updateVisualizerPrefs: (patch: Partial<VisualizerPrefs>) => void;
  setVisualizerRunning: (running: boolean) => void;
  setVisualizerFullscreen: (fullscreen: boolean) => void;
  setVisualizerStatus: (payload: { active: boolean; deviceName: string; error: string | null }) => void;
}

export const useAudioStore = create<AudioStoreState>((set, get) => ({
  activeView: 'mixer',
  maxView: false,
  theme: loadSavedTheme(),
  appVersion: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '',

  bridgeStatus: isElectronEnv ? 'starting' : 'unavailable',
  bridgeError: isElectronEnv
    ? null
    : 'ไม่สามารถเชื่อมต่อระบบเสียง Windows ได้ กรุณาเปิดโปรแกรม NexMix Control บน Windows 10 (64-bit)',
  bridgeRestartAttempts: 0,

  masterVolume: 0,
  masterMuted: false,
  deviceId: '',
  deviceName: isElectronEnv ? 'กำลังอ่านอุปกรณ์เสียง...' : 'ไม่พบอุปกรณ์เสียง',
  followDefault: true,
  isDraggingMaster: false,

  devices: [],

  sessions: [],
  draggingAppIds: {},
  soloedAppIds: [],
  preSoloMuteMap: null,

  routingPendingIds: {},
  clearingAllRoutes: false,
  routingError: null,

  eq: createInitialEqState(),
  apoStatus: INITIAL_APO_STATUS,

  visualizer: loadSavedVisualizerPrefs(),
  visualizerRunning: loadSavedVisualizerPrefs().enabled,
  visualizerFullscreen: false,
  visualizerCaptureActive: false,
  visualizerDeviceName: '',
  visualizerError: null,

  setActiveView: (view) => set({ activeView: view }),
  toggleMaxView: () => set((s) => ({ maxView: !s.maxView })),

  setTheme: (theme) => {
    try {
      localStorage.setItem(STORAGE_THEME_KEY, theme);
    } catch {
      // Ignore storage errors
    }
    set({ theme });
  },

  setAppVersion: (version) => {
    if (version && typeof version === 'string') {
      set({ appVersion: version });
    }
  },

  setBridgeStatus: (status, error = null, attempts = 0) =>
    set({ bridgeStatus: status, bridgeError: error, bridgeRestartAttempts: attempts }),

  applyMasterFromBridge: (payload) =>
    set((s) => ({
      masterVolume: s.isDraggingMaster ? s.masterVolume : clamp01(payload.volume),
      masterMuted: payload.muted,
      deviceId: payload.deviceId,
      deviceName: payload.deviceName || s.deviceName,
      followDefault: payload.followDefault ?? s.followDefault,
    })),

  applyDevicesFromBridge: (payload) =>
    set((s) => ({
      devices: payload.devices,
      deviceId: payload.selectedDeviceId || s.deviceId,
      followDefault: payload.followDefault,
    })),

  applySessionsFromBridge: (incoming) => {
    const state = get();
    const prevById = new Map(state.sessions.map((item) => [item.id, item]));

    // Preserve incoming alphabetical order from AudioBridge (System Sounds last)
    const merged = incoming.map((item) => {
      if (state.draggingAppIds[item.id]) {
        const prev = prevById.get(item.id);
        if (prev) {
          return { ...item, volume: prev.volume };
        }
      }
      return item;
    });

    // Drop soloed IDs that disappeared (e.g. app closed)
    const nextSoloIds = state.soloedAppIds.filter((id) => merged.some((s) => s.id === id));
    let nextBackup = state.preSoloMuteMap;

    if (nextSoloIds.length === 0 && state.preSoloMuteMap) {
      // Restore remaining apps if the last soloed app exited
      for (const s of merged) {
        if (s.id in state.preSoloMuteMap) {
          const restoreMuted = state.preSoloMuteMap[s.id];
          if (s.muted !== restoreMuted) {
            s.muted = restoreMuted;
            if (window.nexmix?.audio) {
              void window.nexmix.audio.setAppMute(s.id, restoreMuted);
            }
          }
        }
      }
      nextBackup = null;
      if (window.nexmix?.audio) {
        void window.nexmix.audio.setSoloBackup(null);
      }
    } else if (nextSoloIds.length > 0 && nextBackup) {
      // Track any newly opened app in backup map so Clear Solo restores properly
      let backupChanged = false;
      const updatedBackup = { ...nextBackup };
      for (const s of merged) {
        if (!(s.id in updatedBackup)) {
          updatedBackup[s.id] = s.muted;
          backupChanged = true;
        }
      }
      if (backupChanged) {
        nextBackup = updatedBackup;
        if (window.nexmix?.audio) {
          void window.nexmix.audio.setSoloBackup(updatedBackup);
        }
      }
    }

    set({
      sessions: merged,
      soloedAppIds: nextSoloIds,
      preSoloMuteMap: nextBackup,
    });
  },

  setDraggingMaster: (dragging) => set({ isDraggingMaster: dragging }),

  setMasterVolume: (volume) => {
    const next = clamp01(volume);
    set({ masterVolume: next });
    if (window.nexmix?.audio) {
      void window.nexmix.audio.setMasterVolume(next);
    }
  },

  toggleMasterMute: () => {
    const nextMuted = !get().masterMuted;
    set({ masterMuted: nextMuted });
    if (window.nexmix?.audio) {
      void window.nexmix.audio.setMasterMute(nextMuted);
    }
  },

  selectOutputDevice: (deviceId) => {
    if (get().soloedAppIds.length > 0) {
      get().clearAllSolo();
    }

    if (window.nexmix?.audio) {
      set({ followDefault: deviceId === '' });
      void window.nexmix.audio.setDevice(deviceId);
    } else {
      const target =
        deviceId === ''
          ? get().devices.find((d) => d.isDefault) ?? get().devices[0]
          : get().devices.find((d) => d.id === deviceId);
      if (target) {
        set({
          followDefault: deviceId === '',
          deviceId: target.id,
          deviceName: target.name,
        });
      }
    }
  },

  refreshDevices: () => {
    if (window.nexmix?.audio) {
      void window.nexmix.audio.refreshDevices();
    }
  },

  setDraggingApp: (id, dragging) =>
    set((s) => {
      const next = { ...s.draggingAppIds };
      if (dragging) next[id] = true;
      else delete next[id];
      return { draggingAppIds: next };
    }),

  setAppVolume: (id, volume) => {
    const next = clamp01(volume);
    set((s) => ({
      sessions: s.sessions.map((item) => (item.id === id ? { ...item, volume: next } : item)),
    }));
    if (window.nexmix?.audio) {
      void window.nexmix.audio.setAppVolume(id, next);
    }
  },

  toggleAppMute: (id) => {
    const target = get().sessions.find((item) => item.id === id);
    if (!target) return;
    const nextMuted = !target.muted;
    set((s) => ({
      sessions: s.sessions.map((item) => (item.id === id ? { ...item, muted: nextMuted } : item)),
    }));
    if (window.nexmix?.audio) {
      void window.nexmix.audio.setAppMute(id, nextMuted);
    }
  },

  toggleAppSolo: (id) => {
    const state = get();
    const isCurrentlySolo = state.soloedAppIds.includes(id);

    if (!isCurrentlySolo) {
      const backup = state.preSoloMuteMap ?? Object.fromEntries(state.sessions.map((s) => [s.id, s.muted]));
      const nextSolo = [...state.soloedAppIds, id];
      const updated = state.sessions.map((s) => {
        const shouldMute = !nextSolo.includes(s.id);
        if (s.muted !== shouldMute && window.nexmix?.audio) {
          void window.nexmix.audio.setAppMute(s.id, shouldMute);
        }
        return { ...s, muted: shouldMute };
      });
      if (window.nexmix?.audio) {
        void window.nexmix.audio.setSoloBackup(backup);
      }
      set({ sessions: updated, soloedAppIds: nextSolo, preSoloMuteMap: backup });
      return;
    }

    const nextSolo = state.soloedAppIds.filter((x) => x !== id);
    if (nextSolo.length === 0) {
      get().clearAllSolo();
      return;
    }

    const updated = state.sessions.map((s) => {
      const shouldMute = !nextSolo.includes(s.id);
      if (s.muted !== shouldMute && window.nexmix?.audio) {
        void window.nexmix.audio.setAppMute(s.id, shouldMute);
      }
      return { ...s, muted: shouldMute };
    });
    set({ sessions: updated, soloedAppIds: nextSolo });
  },

  clearAllSolo: () => {
    const state = get();
    const backup = state.preSoloMuteMap;
    const updated = state.sessions.map((s) => {
      const restoredMute = backup && s.id in backup ? backup[s.id] : false;
      if (s.muted !== restoredMute && window.nexmix?.audio) {
        void window.nexmix.audio.setAppMute(s.id, restoredMute);
      }
      return { ...s, muted: restoredMute };
    });
    if (window.nexmix?.audio) {
      void window.nexmix.audio.setSoloBackup(null);
    }
    set({ sessions: updated, soloedAppIds: [], preSoloMuteMap: null });
  },

  refreshSessions: () => {
    if (window.nexmix?.audio) {
      void window.nexmix.audio.refreshSessions();
    }
  },

  setAppOutputDevice: async (id, deviceId) => {
    const audio = window.nexmix?.audio;
    if (!audio) {
      set({ routingError: 'ไม่สามารถสลับอุปกรณ์เสียงออกได้ในโหมดนี้' });
      return;
    }

    set((s) => ({
      routingPendingIds: { ...s.routingPendingIds, [id]: true },
      routingError: null,
    }));

    try {
      const result = await audio.setAppOutputDevice(id, deviceId);
      if (!result.ok) {
        set({
          routingError: result.error ?? 'สลับอุปกรณ์เสียงออกไม่สำเร็จ',
        });
      } else {
        set({ routingError: null });
      }
    } catch {
      set({
        routingError: 'เกิดข้อผิดพลาดขณะสลับอุปกรณ์เสียงออก',
      });
    } finally {
      set((s) => {
        const nextPending = { ...s.routingPendingIds };
        delete nextPending[id];
        return { routingPendingIds: nextPending };
      });
    }
  },

  clearAllAppOutputDevices: async () => {
    const audio = window.nexmix?.audio;
    if (!audio) {
      set({ routingError: 'ไม่สามารถคืนค่าอุปกรณ์เสียงเริ่มต้นได้ในโหมดนี้' });
      return;
    }

    set({ clearingAllRoutes: true, routingError: null });
    try {
      const result = await audio.clearAllAppOutputDevices();
      if (!result.ok) {
        set({
          routingError: result.error ?? 'คืนค่าอุปกรณ์เสียงเริ่มต้นไม่สำเร็จ',
        });
      } else {
        set({ routingError: null });
      }
    } catch {
      set({
        routingError: 'เกิดข้อผิดพลาดขณะคืนค่าอุปกรณ์เสียงเริ่มต้น',
      });
    } finally {
      set({ clearingAllRoutes: false });
    }
  },

  clearRoutingError: () => set({ routingError: null }),

  setApoStatus: (status, hydrateEq = false) => {
    if (hydrateEq && status.savedEq) {
      set({ apoStatus: status, eq: status.savedEq });
    } else {
      set({ apoStatus: status });
    }
  },

  refreshApoStatus: (hydrateEq = false) => {
    if (!window.nexmix?.eq) return;
    void window.nexmix.eq.getStatus().then((status) => {
      get().setApoStatus(status, hydrateEq);
    });
  },

  setEqBand: (index, patch, flush = false) => {
    const current = get().eq;
    const bands = current.bands.map((band, idx) => {
      if (idx !== index) return band;
      return {
        ...band,
        freq: patch.freq !== undefined ? Math.round(clamp(patch.freq, 20, 20000)) : band.freq,
        gain: patch.gain !== undefined ? Number(clamp(patch.gain, -15, 15).toFixed(1)) : band.gain,
        q: patch.q !== undefined ? Number(clamp(patch.q, 0.3, 10).toFixed(2)) : band.q,
      };
    }) as EqState['bands'];

    const nextEq: EqState = {
      bypass: current.bypass,
      preamp: current.bypass ? 0 : calcAutoPreamp(bands),
      bands,
    };

    set({ eq: nextEq });
    if (get().apoStatus.installed) {
      scheduleApoWrite(nextEq, flush, (st) => get().setApoStatus(st, false));
    }
  },

  flushEqToApo: () => {
    if (get().apoStatus.installed) {
      scheduleApoWrite(get().eq, true, (st) => get().setApoStatus(st, false));
    }
  },

  applyEqPreset: (preset) => {
    const bands = EQ_PRESETS[preset].map((b) => ({ ...b })) as EqState['bands'];
    const nextEq: EqState = {
      bypass: false,
      preamp: calcAutoPreamp(bands),
      bands,
    };
    set({ eq: nextEq });
    if (get().apoStatus.installed) {
      scheduleApoWrite(nextEq, true, (st) => get().setApoStatus(st, false));
    }
  },

  toggleEqBypass: () => {
    const current = get().eq;
    const nextBypass = !current.bypass;
    const nextEq: EqState = {
      bypass: nextBypass,
      preamp: nextBypass ? 0 : calcAutoPreamp(current.bands),
      bands: current.bands,
    };
    set({ eq: nextEq });
    if (get().apoStatus.installed) {
      scheduleApoWrite(nextEq, true, (st) => get().setApoStatus(st, false));
    }
  },

  resetEq: () => {
    get().applyEqPreset('flat');
  },

  applyProfileSnapshot: (snapshot) => {
    const state = get();

    // 1. Apply Master volume & mute
    const nextMasterVol = clamp01(snapshot.masterVolume);
    const nextMasterMuted = Boolean(snapshot.masterMuted);
    if (window.nexmix?.audio) {
      void window.nexmix.audio.setMasterVolume(nextMasterVol);
      void window.nexmix.audio.setMasterMute(nextMasterMuted);
    }

    // 2. Sanitize & apply 4-band EQ + auto preamp
    const safeBands = state.eq.bands.map((fallback, idx) => {
      const incoming = snapshot.eq.bands[idx];
      if (!incoming) return { ...fallback };
      const validType =
        incoming.type === 'LSC' || incoming.type === 'PK' || incoming.type === 'HSC'
          ? incoming.type
          : fallback.type;
      return {
        ...fallback,
        type: validType,
        freq: Math.round(clamp(incoming.freq, 20, 20000)),
        gain: Number(clamp(incoming.gain, -15, 15).toFixed(1)),
        q: Number(clamp(incoming.q, 0.3, 10).toFixed(2)),
      };
    }) as EqState['bands'];
    const nextBypass = Boolean(snapshot.eq.bypass);
    const nextEq: EqState = {
      bypass: nextBypass,
      preamp: nextBypass ? 0 : calcAutoPreamp(safeBands),
      bands: safeBands,
    };

    // 3. Apply per-app settings matched by normalized app name (skip closed apps)
    let matchedApps = 0;
    let skippedApps = 0;
    let nextSessions = state.sessions;
    let nextSoloIds = state.soloedAppIds;
    let nextSoloBackup = state.preSoloMuteMap;

    const hasProfileApps = Array.isArray(snapshot.apps) && snapshot.apps.length > 0;
    const soloBackup = state.preSoloMuteMap;
    const wasSoloActive = state.soloedAppIds.length > 0 || soloBackup !== null;

    if (hasProfileApps) {
      if (wasSoloActive) {
        nextSoloIds = [];
        nextSoloBackup = null;
        if (window.nexmix?.audio) {
          void window.nexmix.audio.setSoloBackup(null);
        }
      }

      const normalizeName = (raw: string) => raw.trim().toLowerCase();
      const targetByName = new Map<string, ProfileAppSetting>();
      for (const entry of snapshot.apps!) {
        const key = normalizeName(entry.name);
        if (!key) continue;
        targetByName.set(key, {
          name: entry.name.trim(),
          volume: clamp01(entry.volume),
          muted: Boolean(entry.muted),
        });
      }

      const matchedKeys = new Set<string>();
      nextSessions = state.sessions.map((session) => {
        const key = normalizeName(session.name);
        const match = targetByName.get(key);
        if (match) {
          matchedKeys.add(key);
          if (window.nexmix?.audio) {
            void window.nexmix.audio.setAppVolume(session.id, match.volume);
            void window.nexmix.audio.setAppMute(session.id, match.muted);
          }
          return {
            ...session,
            volume: match.volume,
            muted: match.muted,
          };
        }

        // Restore pre-Solo mute state for apps not included in the loaded profile
        if (wasSoloActive && soloBackup && session.id in soloBackup) {
          const restoredMuted = Boolean(soloBackup[session.id]);
          if (session.muted !== restoredMuted) {
            if (window.nexmix?.audio) {
              void window.nexmix.audio.setAppMute(session.id, restoredMuted);
            }
            return {
              ...session,
              muted: restoredMuted,
            };
          }
        }

        return session;
      });

      matchedApps = matchedKeys.size;
      skippedApps = Math.max(0, targetByName.size - matchedKeys.size);
    }

    set({
      masterVolume: nextMasterVol,
      masterMuted: nextMasterMuted,
      eq: nextEq,
      sessions: nextSessions,
      soloedAppIds: nextSoloIds,
      preSoloMuteMap: nextSoloBackup,
    });

    if (get().apoStatus.installed) {
      scheduleApoWrite(nextEq, true, (st) => get().setApoStatus(st, false));
    }

    return { matchedApps, skippedApps };
  },

  updateVisualizerPrefs: (patch) => {
    const state = get();
    const nextPrefs: VisualizerPrefs = {
      style: patch.style ?? state.visualizer.style,
      colorScheme: patch.colorScheme ?? state.visualizer.colorScheme,
      visTheme: patch.visTheme ?? state.visualizer.visTheme,
      sensitivity:
        patch.sensitivity !== undefined
          ? Math.round(clamp(patch.sensitivity, 0, 100))
          : state.visualizer.sensitivity,
      smoothing:
        patch.smoothing !== undefined
          ? Math.round(clamp(patch.smoothing, 0, 100))
          : state.visualizer.smoothing,
      enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : state.visualizer.enabled,
      panelOpen: patch.panelOpen !== undefined ? Boolean(patch.panelOpen) : state.visualizer.panelOpen,
    };
    persistVisualizerPrefs(nextPrefs);

    if (patch.enabled === false) {
      set({
        visualizer: nextPrefs,
        visualizerRunning: false,
        visualizerCaptureActive: false,
      });
      return;
    }

    set({ visualizer: nextPrefs });
  },

  setVisualizerRunning: (running) => {
    if (running && !get().visualizer.enabled) return;
    set({ visualizerRunning: running });
  },

  setVisualizerFullscreen: (fullscreen) => set({ visualizerFullscreen: fullscreen }),

  setVisualizerStatus: (payload) =>
    set({
      visualizerCaptureActive: payload.active,
      visualizerDeviceName: payload.deviceName,
      visualizerError: payload.error,
    }),
}));
