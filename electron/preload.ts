/**
 * Secure Electron preload script exposing a strictly scoped IPC bridge
 * for window controls, Windows Core Audio, Equalizer APO, and app version.
 */
import { contextBridge, ipcRenderer } from 'electron';

export interface WindowStateInfo {
  isMaximized: boolean;
}

export interface WindowVisibilityInfo {
  visible: boolean;
}

export type BridgeStatus = 'starting' | 'connected' | 'restarting' | 'error';

export interface BridgeStatusInfo {
  status: BridgeStatus;
  error: string | null;
  attempts?: number;
}

export interface MasterStatePayload {
  volume: number;
  muted: boolean;
  deviceId: string;
  deviceName: string;
  followDefault: boolean;
}

export interface OutputDeviceInfo {
  id: string;
  name: string;
  isDefault: boolean;
}

export interface DeviceListPayload {
  devices: OutputDeviceInfo[];
  selectedDeviceId: string;
  followDefault: boolean;
}

export interface AppSessionInfo {
  id: string;
  name: string;
  icon: string | null;
  isSystem: boolean;
  isActive: boolean;
  volume: number;
  muted: boolean;
  outputDeviceId: string;
  actualDeviceId: string;
  actualDeviceName: string;
  deviceMasterVolume: number;
  deviceMasterMuted: boolean;
  canSwitchOutput: boolean;
}

export interface AppRoutingResult {
  ok: boolean;
  error: string | null;
  id?: string;
  deviceId?: string;
}

export interface MasterMeterPayload {
  left: number;
  right: number;
  apps?: Record<string, number>;
}

export interface VisualizerDataPayload {
  bands: number[];
  waveform: number[];
  left: number;
  right: number;
}

export interface VisualizerStatusPayload {
  active: boolean;
  deviceName: string;
  error: string | null;
}

contextBridge.exposeInMainWorld('nexmix', {
  isElectron: true,
  platform: process.platform,
  getVersion: () => ipcRenderer.invoke('app:get-version'),
  windowControls: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
    onStateChange: (cb: (info: WindowStateInfo) => void) => {
      const listener = (_event: unknown, info: WindowStateInfo) => cb(info);
      ipcRenderer.on('window:state', listener);
      return () => {
        ipcRenderer.removeListener('window:state', listener);
      };
    },
    onVisibilityChange: (cb: (info: WindowVisibilityInfo) => void) => {
      const listener = (_event: unknown, info: WindowVisibilityInfo) => cb(info);
      ipcRenderer.on('window:visibility', listener);
      return () => {
        ipcRenderer.removeListener('window:visibility', listener);
      };
    },
  },
  audio: {
    getState: () => ipcRenderer.invoke('audio:get-state'),
    setMasterVolume: (volume: number) => ipcRenderer.invoke('audio:set-master-volume', volume),
    setMasterMute: (muted: boolean) => ipcRenderer.invoke('audio:set-master-mute', muted),
    setDevice: (deviceId: string) => ipcRenderer.invoke('audio:set-device', deviceId),
    refreshDevices: () => ipcRenderer.invoke('audio:refresh-devices'),
    refreshSessions: () => ipcRenderer.invoke('audio:refresh-sessions'),
    setAppVolume: (id: string, volume: number) => ipcRenderer.invoke('audio:set-app-volume', id, volume),
    setAppMute: (id: string, muted: boolean) => ipcRenderer.invoke('audio:set-app-mute', id, muted),
    setAppOutputDevice: (id: string, deviceId: string) =>
      ipcRenderer.invoke('audio:set-app-output-device', id, deviceId),
    clearAllAppOutputDevices: () => ipcRenderer.invoke('audio:clear-all-app-output-devices'),
    setSoloBackup: (backup: Record<string, boolean> | null) =>
      ipcRenderer.invoke('audio:set-solo-backup', backup),
    restartBridge: () => ipcRenderer.invoke('audio:restart-bridge'),
    onStatus: (cb: (info: BridgeStatusInfo) => void) => {
      const listener = (_event: unknown, info: BridgeStatusInfo) => cb(info);
      ipcRenderer.on('audio:status', listener);
      return () => {
        ipcRenderer.removeListener('audio:status', listener);
      };
    },
    onMaster: (cb: (payload: MasterStatePayload) => void) => {
      const listener = (_event: unknown, payload: MasterStatePayload) => cb(payload);
      ipcRenderer.on('audio:master', listener);
      return () => {
        ipcRenderer.removeListener('audio:master', listener);
      };
    },
    onDevices: (cb: (payload: DeviceListPayload) => void) => {
      const listener = (_event: unknown, payload: DeviceListPayload) => cb(payload);
      ipcRenderer.on('audio:devices', listener);
      return () => {
        ipcRenderer.removeListener('audio:devices', listener);
      };
    },
    onSessions: (cb: (sessions: AppSessionInfo[]) => void) => {
      const listener = (_event: unknown, sessions: AppSessionInfo[]) => cb(sessions);
      ipcRenderer.on('audio:sessions', listener);
      return () => {
        ipcRenderer.removeListener('audio:sessions', listener);
      };
    },
    onMeter: (cb: (payload: MasterMeterPayload) => void) => {
      const listener = (_event: unknown, payload: MasterMeterPayload) => cb(payload);
      ipcRenderer.on('audio:meter', listener);
      return () => {
        ipcRenderer.removeListener('audio:meter', listener);
      };
    },
    onError: (cb: (payload: { message: string }) => void) => {
      const listener = (_event: unknown, payload: { message: string }) => cb(payload);
      ipcRenderer.on('audio:error', listener);
      return () => {
        ipcRenderer.removeListener('audio:error', listener);
      };
    },
  },
  eq: {
    getStatus: () => ipcRenderer.invoke('eq:get-status'),
    apply: (eqState: unknown) => ipcRenderer.invoke('eq:apply', eqState),
  },
  visualizer: {
    start: () => ipcRenderer.invoke('visualizer:start'),
    stop: () => ipcRenderer.invoke('visualizer:stop'),
    isVisible: () => ipcRenderer.invoke('visualizer:is-visible'),
    onData: (cb: (payload: VisualizerDataPayload) => void) => {
      const listener = (_event: unknown, payload: VisualizerDataPayload) => cb(payload);
      ipcRenderer.on('visualizer:data', listener);
      return () => {
        ipcRenderer.removeListener('visualizer:data', listener);
      };
    },
    onStatus: (cb: (payload: VisualizerStatusPayload) => void) => {
      const listener = (_event: unknown, payload: VisualizerStatusPayload) => cb(payload);
      ipcRenderer.on('visualizer:status', listener);
      return () => {
        ipcRenderer.removeListener('visualizer:status', listener);
      };
    },
  },
});
