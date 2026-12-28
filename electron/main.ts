/**
 * Electron Main process for NexMix Control (Windows PC Audio).
 * Enforces a single instance, runs persistently in the Windows System Tray,
 * hides the window on X / Alt+F4, spawns the native Windows audio helper
 * (via process.resourcesPath in packaged builds), auto-restarts it if needed,
 * manages Equalizer APO nexmix.txt safely, restores any active Solo mute backup
 * and stops AudioBridge.exe cleanly on real quit or OS session end.
 */
import { app, BrowserWindow, ipcMain, Menu, nativeImage, Tray, type IpcMainInvokeEvent } from 'electron';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { applyApoEq, getApoStatus } from './equalizerApo';

interface StoredBounds {
  width: number;
  height: number;
  x?: number;
  y?: number;
  isMaximized?: boolean;
}

type BridgeStatus = 'starting' | 'connected' | 'restarting' | 'error';

interface MasterStatePayload {
  volume: number;
  muted: boolean;
  deviceId: string;
  deviceName: string;
  followDefault: boolean;
}

interface OutputDeviceInfo {
  id: string;
  name: string;
  isDefault: boolean;
}

interface DeviceListPayload {
  devices: OutputDeviceInfo[];
  selectedDeviceId: string;
  followDefault: boolean;
}

interface AppSessionInfo {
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

interface AppRoutingResult {
  ok: boolean;
  error: string | null;
  id?: string;
  deviceId?: string;
}

interface PendingCommand {
  resolve: (result: AppRoutingResult) => void;
  timer: NodeJS.Timeout;
}

interface VisualizerDataPayload {
  bands: number[];
  waveform: number[];
  left: number;
  right: number;
}

interface VisualizerStatusPayload {
  active: boolean;
  deviceName: string;
  error: string | null;
}

const DEFAULT_BOUNDS: StoredBounds = {
  width: 1440,
  height: 900,
};

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let bridgeProc: ChildProcessWithoutNullStreams | null = null;
let restartTimer: NodeJS.Timeout | null = null;
let isQuitting = false;
let quitCompleted = false;
let quitPromise: Promise<void> | null = null;
let restartAttempts = 0;

let bridgeStatus: BridgeStatus = 'starting';
let lastBridgeError: string | null = null;
let lastMaster: MasterStatePayload | null = null;
let lastDevices: DeviceListPayload = {
  devices: [],
  selectedDeviceId: '',
  followDefault: true,
};
let lastSessions: AppSessionInfo[] = [];

// Safety backup: if the user quits NexMix while Solo is active, restore original mutes
let pendingSoloRestore: Record<string, boolean> | null = null;
let commandSeq = 0;
const pendingCommands = new Map<string, PendingCommand>();

function getBoundsFile(): string {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function loadWindowBounds(): StoredBounds {
  try {
    const filePath = getBoundsFile();
    if (!fs.existsSync(filePath)) return DEFAULT_BOUNDS;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredBounds>;
    const width =
      typeof parsed.width === 'number' && parsed.width >= 1280 ? parsed.width : DEFAULT_BOUNDS.width;
    const height =
      typeof parsed.height === 'number' && parsed.height >= 720
        ? parsed.height
        : DEFAULT_BOUNDS.height;
    return {
      width,
      height,
      x: typeof parsed.x === 'number' ? parsed.x : undefined,
      y: typeof parsed.y === 'number' ? parsed.y : undefined,
      isMaximized: Boolean(parsed.isMaximized),
    };
  } catch {
    return DEFAULT_BOUNDS;
  }
}

function saveWindowBounds(win: BrowserWindow): void {
  try {
    const isMaximized = win.isMaximized();
    const bounds = isMaximized ? win.getNormalBounds() : win.getBounds();
    const payload: StoredBounds = {
      width: Math.max(1280, bounds.width),
      height: Math.max(720, bounds.height),
      x: bounds.x,
      y: bounds.y,
      isMaximized,
    };
    fs.writeFileSync(getBoundsFile(), JSON.stringify(payload, null, 2), 'utf8');
  } catch {
    // Non-fatal persistence error
  }
}

function sendToRenderer(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function setBridgeStatus(status: BridgeStatus, errorMessage: string | null = null): void {
  bridgeStatus = status;
  lastBridgeError = errorMessage;
  sendToRenderer('audio:status', {
    status,
    error: errorMessage,
    attempts: restartAttempts,
  });
}

function resolveBridgeExecutable(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'AudioBridge.exe');
  }
  return path.join(__dirname, '../native/out/AudioBridge.exe');
}

function resolveIconPath(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'icon.png');
  }
  return path.join(__dirname, '../build/icon.png');
}

function sendBridgeCommand(payload: Record<string, unknown>): void {
  if (!bridgeProc || bridgeProc.killed || !bridgeProc.stdin.writable) return;
  try {
    bridgeProc.stdin.write(`${JSON.stringify(payload)}\n`);
  } catch {
    // Process may be exiting
  }
}

function flushSoloRestoreBeforeExit(): void {
  if (!pendingSoloRestore) return;
  const entries = Object.entries(pendingSoloRestore);
  pendingSoloRestore = null;
  for (const [id, muted] of entries) {
    sendBridgeCommand({ cmd: 'setAppMute', id, muted: Boolean(muted) });
  }
}

function resolveAllPendingCommands(errorMessage: string): void {
  for (const [reqId, pending] of pendingCommands.entries()) {
    clearTimeout(pending.timer);
    pending.resolve({ ok: false, error: errorMessage });
    pendingCommands.delete(reqId);
  }
}

function sendBridgeCommandWithResult(
  payload: Record<string, unknown>,
  timeoutMs = 5000
): Promise<AppRoutingResult> {
  if (!bridgeProc || bridgeProc.killed || !bridgeProc.stdin.writable) {
    return Promise.resolve({
      ok: false,
      error: 'ไม่สามารถเชื่อมต่อระบบเสียง Windows ได้',
    });
  }

  commandSeq += 1;
  const reqId = `req_${commandSeq}_${Date.now()}`;

  return new Promise<AppRoutingResult>((resolve) => {
    const timer = setTimeout(() => {
      pendingCommands.delete(reqId);
      resolve({
        ok: false,
        error: 'หมดเวลารอการตอบกลับจากระบบเสียง Windows',
      });
    }, timeoutMs);

    pendingCommands.set(reqId, { resolve, timer });

    try {
      bridgeProc!.stdin.write(`${JSON.stringify({ ...payload, reqId })}\n`);
    } catch {
      clearTimeout(timer);
      pendingCommands.delete(reqId);
      resolve({
        ok: false,
        error: 'ไม่สามารถส่งคำสั่งไปยังระบบเสียง Windows ได้',
      });
    }
  });
}

function stopBridgeAsync(restoreSolo: boolean): Promise<void> {
  if (restartTimer) {
    clearTimeout(restartTimer);
    restartTimer = null;
  }

  resolveAllPendingCommands('การเชื่อมต่อระบบเสียงหยุดทำงานระหว่างส่งคำสั่ง');

  if (restoreSolo) {
    flushSoloRestoreBeforeExit();
  }

  const proc = bridgeProc;
  bridgeProc = null;
  if (!proc) return Promise.resolve();

  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(killTimer);
      resolve();
    };

    if (proc.exitCode !== null || proc.killed) {
      finish();
      return;
    }

    proc.once('exit', finish);

    const killTimer = setTimeout(() => {
      try {
        if (proc.exitCode === null && !proc.killed) {
          proc.kill();
        }
      } catch {
        // Ignore already exited
      }
      finish();
    }, 900);

    try {
      if (proc.stdin.writable) {
        proc.stdin.write(`${JSON.stringify({ cmd: 'shutdown' })}\n`);
        proc.stdin.end();
      } else {
        proc.kill();
      }
    } catch {
      try {
        proc.kill();
      } catch {
        // Ignore pipe close errors
      }
      finish();
    }
  });
}

function scheduleBridgeRestart(reason: string): void {
  if (isQuitting || restartTimer) return;
  restartAttempts += 1;
  const delayMs = Math.min(5000, 700 * restartAttempts);
  setBridgeStatus('restarting', reason);
  restartTimer = setTimeout(() => {
    restartTimer = null;
    startBridge();
  }, delayMs);
}

function handleBridgeLine(line: string): void {
  const trimmed = line.trim();
  if (!trimmed) return;

  let msg: Record<string, unknown>;
  try {
    msg = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    return;
  }

  const type = msg.type;
  if (type === 'ready' || type === 'master') {
    const payload: MasterStatePayload = {
      volume: typeof msg.volume === 'number' ? Math.max(0, Math.min(1, msg.volume)) : 0,
      muted: Boolean(msg.muted),
      deviceId: typeof msg.deviceId === 'string' ? msg.deviceId : '',
      deviceName: typeof msg.deviceName === 'string' ? msg.deviceName : 'Default Output',
      followDefault: msg.followDefault !== false,
    };
    lastMaster = payload;
    if (type === 'ready') {
      restartAttempts = 0;
      setBridgeStatus('connected', null);
    }
    sendToRenderer('audio:master', payload);
  } else if (type === 'devices') {
    const rawDevices = Array.isArray(msg.devices) ? msg.devices : [];
    const devices: OutputDeviceInfo[] = rawDevices
      .filter((d): d is Record<string, unknown> => Boolean(d) && typeof d === 'object')
      .map((d) => ({
        id: typeof d.id === 'string' ? d.id : '',
        name: typeof d.name === 'string' ? d.name : 'Playback Device',
        isDefault: Boolean(d.isDefault),
      }))
      .filter((d) => d.id.length > 0);
    lastDevices = {
      devices,
      selectedDeviceId: typeof msg.selectedDeviceId === 'string' ? msg.selectedDeviceId : '',
      followDefault: msg.followDefault !== false,
    };
    sendToRenderer('audio:devices', lastDevices);
  } else if (type === 'sessions') {
    const rawSessions = Array.isArray(msg.sessions) ? msg.sessions : [];
    const sessions: AppSessionInfo[] = rawSessions
      .filter((s): s is Record<string, unknown> => Boolean(s) && typeof s === 'object')
      .map((s) => ({
        id: typeof s.id === 'string' ? s.id : '',
        name: typeof s.name === 'string' ? s.name : 'App',
        icon: typeof s.icon === 'string' && s.icon.startsWith('data:image/png;base64,') ? s.icon : null,
        isSystem: Boolean(s.isSystem),
        isActive: Boolean(s.isActive),
        volume: typeof s.volume === 'number' ? Math.max(0, Math.min(1, s.volume)) : 1,
        muted: Boolean(s.muted),
        outputDeviceId: typeof s.outputDeviceId === 'string' ? s.outputDeviceId : '',
        actualDeviceId: typeof s.actualDeviceId === 'string' ? s.actualDeviceId : '',
        actualDeviceName:
          typeof s.actualDeviceName === 'string' && s.actualDeviceName.length > 0
            ? s.actualDeviceName
            : (lastMaster?.deviceName ?? 'Default Output'),
        deviceMasterVolume:
          typeof s.deviceMasterVolume === 'number' && Number.isFinite(s.deviceMasterVolume)
            ? Math.max(0, Math.min(1, s.deviceMasterVolume))
            : (lastMaster?.volume ?? 1),
        deviceMasterMuted:
          typeof s.deviceMasterMuted === 'boolean'
            ? s.deviceMasterMuted
            : (lastMaster?.muted ?? false),
        canSwitchOutput: s.canSwitchOutput !== false && !s.isSystem,
      }))
      .filter((s) => s.id.length > 0);
    lastSessions = sessions;
    sendToRenderer('audio:sessions', sessions);
  } else if (type === 'commandResult') {
    const reqId = typeof msg.reqId === 'string' ? msg.reqId : '';
    const pending = reqId ? pendingCommands.get(reqId) : undefined;
    if (pending) {
      clearTimeout(pending.timer);
      pendingCommands.delete(reqId);
      pending.resolve({
        ok: Boolean(msg.ok),
        error: typeof msg.error === 'string' ? msg.error : null,
        id: typeof msg.id === 'string' ? msg.id : undefined,
        deviceId: typeof msg.deviceId === 'string' ? msg.deviceId : undefined,
      });
    }
  } else if (type === 'meter') {
    const apps: Record<string, number> = {};
    if (msg.apps && typeof msg.apps === 'object') {
      for (const [k, v] of Object.entries(msg.apps as Record<string, unknown>)) {
        if (typeof v === 'number' && Number.isFinite(v)) {
          apps[k] = Math.max(0, Math.min(1, v));
        }
      }
    }
    sendToRenderer('audio:meter', {
      left: typeof msg.left === 'number' ? Math.max(0, Math.min(1, msg.left)) : 0,
      right: typeof msg.right === 'number' ? Math.max(0, Math.min(1, msg.right)) : 0,
      apps,
    });
  } else if (type === 'visualizer') {
    const rawBands = Array.isArray(msg.bands) ? msg.bands : [];
    const rawWaveform = Array.isArray(msg.waveform) ? msg.waveform : [];
    const payload: VisualizerDataPayload = {
      bands: rawBands.map((v) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0)),
      waveform: rawWaveform.map((v) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0)),
      left: typeof msg.left === 'number' && Number.isFinite(msg.left) ? Math.max(0, Math.min(1, msg.left)) : 0,
      right: typeof msg.right === 'number' && Number.isFinite(msg.right) ? Math.max(0, Math.min(1, msg.right)) : 0,
    };
    sendToRenderer('visualizer:data', payload);
  } else if (type === 'visualizerStatus') {
    const payload: VisualizerStatusPayload = {
      active: Boolean(msg.active),
      deviceName: typeof msg.deviceName === 'string' ? msg.deviceName : '',
      error: typeof msg.error === 'string' ? msg.error : null,
    };
    sendToRenderer('visualizer:status', payload);
  } else if (type === 'error') {
    const message = typeof msg.message === 'string' ? msg.message : 'AudioBridge error';
    lastBridgeError = message;
    sendToRenderer('audio:error', { message });
  }
}

function startBridge(): void {
  if (isQuitting) return;
  if (process.platform !== 'win32') {
    setBridgeStatus('error', 'รองรับระบบควบคุมเสียงเฉพาะ Windows 10 (64-bit) เท่านั้น');
    return;
  }

  const exePath = resolveBridgeExecutable();
  if (!fs.existsSync(exePath)) {
    setBridgeStatus('error', 'ไม่พบส่วนประกอบระบบเสียงของโปรแกรม กรุณาติดตั้ง NexMix Control ใหม่อีกครั้ง');
    return;
  }

  if (restartAttempts === 0) {
    setBridgeStatus('starting', null);
  }

  try {
    const proc = spawn(exePath, [], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    bridgeProc = proc;

    const rl = readline.createInterface({ input: proc.stdout });
    rl.on('line', handleBridgeLine);

    proc.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8').trim();
      if (text) {
        sendToRenderer('audio:error', { message: text });
      }
    });

    proc.on('error', () => {
      if (bridgeProc !== proc) return;
      bridgeProc = null;
      scheduleBridgeRestart('ไม่สามารถเริ่มระบบเสียง Windows ได้ กำลังลองเชื่อมต่อใหม่...');
    });

    proc.on('exit', () => {
      rl.close();
      if (bridgeProc !== proc) return;
      bridgeProc = null;
      resolveAllPendingCommands('การเชื่อมต่อระบบเสียงหยุดทำงานระหว่างส่งคำสั่ง');
      if (!isQuitting) {
        scheduleBridgeRestart('การเชื่อมต่อระบบเสียงหยุดทำงาน กำลังเชื่อมต่อใหม่...');
      }
    });
  } catch {
    scheduleBridgeRestart('เกิดข้อผิดพลาดในการเชื่อมต่อระบบเสียง กำลังลองใหม่...');
  }
}

function sendWindowState(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('window:state', {
      isMaximized: mainWindow.isMaximized(),
    });
  }
}

function showMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }

  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  if (!mainWindow.isVisible()) {
    mainWindow.show();
  }
  mainWindow.focus();
}

function destroyTray(): void {
  if (tray) {
    tray.destroy();
    tray = null;
  }
}

function createTray(): void {
  if (tray) return;

  const iconPath = resolveIconPath();
  const loadedIcon = fs.existsSync(iconPath)
    ? nativeImage.createFromPath(iconPath)
    : nativeImage.createEmpty();

  tray = new Tray(loadedIcon);
  tray.setToolTip('NexMix Control');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'เปิดหน้าต่าง',
      click: () => {
        showMainWindow();
      },
    },
    { type: 'separator' },
    {
      label: 'ออกจากโปรแกรม',
      click: () => {
        void performGracefulQuit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);
  tray.on('click', () => {
    showMainWindow();
  });
  tray.on('double-click', () => {
    showMainWindow();
  });
}

function performGracefulQuit(): Promise<void> {
  if (quitPromise) return quitPromise;

  isQuitting = true;
  if (mainWindow && !mainWindow.isDestroyed()) {
    saveWindowBounds(mainWindow);
  }

  quitPromise = (async () => {
    await stopBridgeAsync(true);
    destroyTray();
    quitCompleted = true;
    app.quit();
  })();

  return quitPromise;
}

function createWindow(): void {
  const saved = loadWindowBounds();
  const iconPath = resolveIconPath();
  const windowIcon = fs.existsSync(iconPath) ? iconPath : undefined;

  mainWindow = new BrowserWindow({
    width: saved.width,
    height: saved.height,
    x: saved.x,
    y: saved.y,
    minWidth: 1280,
    minHeight: 720,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#0b0e1a',
    icon: windowIcon,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (saved.isMaximized) {
    mainWindow.maximize();
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
    // Push initial cached state once the renderer is ready
    sendToRenderer('audio:status', {
      status: bridgeStatus,
      error: lastBridgeError,
      attempts: restartAttempts,
    });
    if (lastMaster) {
      sendToRenderer('audio:master', lastMaster);
    }
    if (lastDevices.devices.length > 0) {
      sendToRenderer('audio:devices', lastDevices);
    }
    if (lastSessions.length > 0) {
      sendToRenderer('audio:sessions', lastSessions);
    }
  });

  mainWindow.on('maximize', sendWindowState);
  mainWindow.on('unmaximize', sendWindowState);

  mainWindow.on('minimize', () => {
    sendBridgeCommand({ cmd: 'stopVisualizer' });
    sendToRenderer('window:visibility', { visible: false });
  });

  mainWindow.on('hide', () => {
    sendBridgeCommand({ cmd: 'stopVisualizer' });
    sendToRenderer('window:visibility', { visible: false });
  });

  mainWindow.on('restore', () => {
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
      sendToRenderer('window:visibility', { visible: true });
    }
  });

  mainWindow.on('show', () => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isMinimized()) {
      sendToRenderer('window:visibility', { visible: true });
    }
  });

  mainWindow.on('close', (event) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      saveWindowBounds(mainWindow);
    }
    if (!isQuitting) {
      event.preventDefault();
      sendBridgeCommand({ cmd: 'stopVisualizer' });
      sendToRenderer('window:visibility', { visible: false });
      mainWindow?.hide();
    }
  });

  // Allow Windows shutdown / restart / sign-out to close cleanly without hanging
  mainWindow.on('session-end', () => {
    void performGracefulQuit();
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle('window:minimize', () => {
    mainWindow?.minimize();
  });

  ipcMain.handle('window:toggle-maximize', () => {
    if (!mainWindow) return { isMaximized: false };
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
    return { isMaximized: mainWindow.isMaximized() };
  });

  ipcMain.handle('window:close', () => {
    mainWindow?.close();
  });

  ipcMain.handle('window:is-maximized', () => {
    return mainWindow?.isMaximized() ?? false;
  });

  ipcMain.handle('audio:get-state', () => {
    return {
      status: bridgeStatus,
      error: lastBridgeError,
      master: lastMaster,
      devices: lastDevices,
      sessions: lastSessions,
    };
  });

  ipcMain.handle('audio:set-master-volume', (_event: IpcMainInvokeEvent, volume: number) => {
    if (typeof volume === 'number' && Number.isFinite(volume)) {
      const clamped = Math.max(0, Math.min(1, volume));
      sendBridgeCommand({ cmd: 'setMasterVolume', volume: clamped });
    }
  });

  ipcMain.handle('audio:set-master-mute', (_event: IpcMainInvokeEvent, muted: boolean) => {
    sendBridgeCommand({ cmd: 'setMasterMute', muted: Boolean(muted) });
  });

  ipcMain.handle('audio:set-device', (_event: IpcMainInvokeEvent, deviceId: string) => {
    sendBridgeCommand({ cmd: 'setDevice', deviceId: typeof deviceId === 'string' ? deviceId : '' });
  });

  ipcMain.handle('audio:refresh-devices', () => {
    sendBridgeCommand({ cmd: 'getDevices' });
  });

  ipcMain.handle('audio:refresh-sessions', () => {
    sendBridgeCommand({ cmd: 'getSessions' });
  });

  ipcMain.handle(
    'audio:set-app-volume',
    (_event: IpcMainInvokeEvent, id: string, volume: number) => {
      if (typeof id === 'string' && typeof volume === 'number' && Number.isFinite(volume)) {
        const clamped = Math.max(0, Math.min(1, volume));
        sendBridgeCommand({ cmd: 'setAppVolume', id, volume: clamped });
      }
    }
  );

  ipcMain.handle('audio:set-app-mute', (_event: IpcMainInvokeEvent, id: string, muted: boolean) => {
    if (typeof id === 'string') {
      sendBridgeCommand({ cmd: 'setAppMute', id, muted: Boolean(muted) });
    }
  });

  ipcMain.handle(
    'audio:set-app-output-device',
    (_event: IpcMainInvokeEvent, id: string, deviceId: string) => {
      if (typeof id !== 'string' || id.length === 0) {
        return { ok: false, error: 'ไม่พบรหัสโปรแกรมที่เลือก' } satisfies AppRoutingResult;
      }
      const target = typeof deviceId === 'string' ? deviceId : '';
      return sendBridgeCommandWithResult({
        cmd: 'setAppOutputDevice',
        id,
        deviceId: target,
      });
    }
  );

  ipcMain.handle('audio:clear-all-app-output-devices', () => {
    return sendBridgeCommandWithResult({
      cmd: 'clearAllAppOutputDevices',
    });
  });

  ipcMain.handle(
    'audio:set-solo-backup',
    (_event: IpcMainInvokeEvent, backup: Record<string, boolean> | null) => {
      if (backup && typeof backup === 'object') {
        const clean: Record<string, boolean> = {};
        for (const [k, v] of Object.entries(backup)) {
          clean[k] = Boolean(v);
        }
        pendingSoloRestore = clean;
      } else {
        pendingSoloRestore = null;
      }
    }
  );

  ipcMain.handle('audio:restart-bridge', async () => {
    restartAttempts = 0;
    await stopBridgeAsync(true);
    startBridge();
  });

  // Visualizer loopback capture IPC
  ipcMain.handle('visualizer:start', () => {
    const visible = Boolean(
      mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized()
    );
    if (!visible) return;
    sendBridgeCommand({ cmd: 'startVisualizer' });
  });

  ipcMain.handle('visualizer:stop', () => {
    sendBridgeCommand({ cmd: 'stopVisualizer' });
  });

  ipcMain.handle('visualizer:is-visible', () => {
    return Boolean(
      mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized()
    );
  });

  // Equalizer APO IPC
  ipcMain.handle('eq:get-status', () => {
    return getApoStatus();
  });

  ipcMain.handle('eq:apply', (_event: IpcMainInvokeEvent, eqState: unknown) => {
    return applyApoEq(eqState);
  });

  // App version from package.json
  ipcMain.handle('app:get-version', () => {
    return app.getVersion();
  });
}

// Enforce a single running instance
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });

  app.whenReady().then(() => {
    registerIpcHandlers();
    createWindow();
    createTray();
    startBridge();

    app.on('activate', () => {
      showMainWindow();
    });
  });

  app.on('before-quit', (event) => {
    if (quitCompleted) return;
    event.preventDefault();
    void performGracefulQuit();
  });

  app.on('will-quit', () => {
    destroyTray();
  });

  app.on('window-all-closed', () => {
    // Stay running in the System Tray until the user explicitly quits from the tray menu
    if (isQuitting) {
      app.quit();
    }
  });

  process.on('SIGINT', () => {
    void performGracefulQuit();
  });

  process.on('SIGTERM', () => {
    void performGracefulQuit();
  });
}
