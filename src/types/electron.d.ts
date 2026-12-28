import type { EqState } from '../audio/eq';

export type BridgeStatus = 'unavailable' | 'starting' | 'connected' | 'restarting' | 'error';

export interface WindowStateInfo {
  isMaximized: boolean;
}

export interface BridgeStatusInfo {
  status: Exclude<BridgeStatus, 'unavailable'>;
  error: string | null;
  attempts?: number;
}

export interface MasterStatePayload {
  volume: number; // 0..1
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
  volume: number; // 0..1
  muted: boolean;
  outputDeviceId: string; // '' = system default
  actualDeviceId: string;
  actualDeviceName: string;
  deviceMasterVolume: number; // 0..1 Master volume of the device this app uses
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
  left: number; // 0..1
  right: number; // 0..1
  apps?: Record<string, number>;
}

export interface ApoStatusInfo {
  installed: boolean;
  configDir: string | null;
  configFile: string | null;
  nexmixFile: string | null;
  backupFile: string | null;
  hasIncludeLine: boolean;
  hasBackup: boolean;
  hasNexmixFile: boolean;
  permissionDenied: boolean;
  error: string | null;
  lastAppliedAt: string | null;
  savedEq: EqState | null;
}

export interface NexMixBridge {
  isElectron: true;
  platform: string;
  getVersion: () => Promise<string>;
  windowControls: {
    minimize: () => Promise<void>;
    toggleMaximize: () => Promise<WindowStateInfo>;
    close: () => Promise<void>;
    isMaximized: () => Promise<boolean>;
    onStateChange: (cb: (info: WindowStateInfo) => void) => () => void;
  };
  audio: {
    getState: () => Promise<{
      status: Exclude<BridgeStatus, 'unavailable'>;
      error: string | null;
      master: MasterStatePayload | null;
      devices: DeviceListPayload;
      sessions: AppSessionInfo[];
    }>;
    setMasterVolume: (volume: number) => Promise<void>;
    setMasterMute: (muted: boolean) => Promise<void>;
    setDevice: (deviceId: string) => Promise<void>;
    refreshDevices: () => Promise<void>;
    refreshSessions: () => Promise<void>;
    setAppVolume: (id: string, volume: number) => Promise<void>;
    setAppMute: (id: string, muted: boolean) => Promise<void>;
    setAppOutputDevice: (id: string, deviceId: string) => Promise<AppRoutingResult>;
    clearAllAppOutputDevices: () => Promise<AppRoutingResult>;
    setSoloBackup: (backup: Record<string, boolean> | null) => Promise<void>;
    restartBridge: () => Promise<void>;
    onStatus: (cb: (info: BridgeStatusInfo) => void) => () => void;
    onMaster: (cb: (payload: MasterStatePayload) => void) => () => void;
    onDevices: (cb: (payload: DeviceListPayload) => void) => () => void;
    onSessions: (cb: (sessions: AppSessionInfo[]) => void) => () => void;
    onMeter: (cb: (payload: MasterMeterPayload) => void) => () => void;
    onError: (cb: (payload: { message: string }) => void) => () => void;
  };
  eq: {
    getStatus: () => Promise<ApoStatusInfo>;
    apply: (eqState: EqState) => Promise<ApoStatusInfo>;
  };
}

declare global {
  const __APP_VERSION__: string;
  interface Window {
    nexmix?: NexMixBridge;
  }
}

export {};
