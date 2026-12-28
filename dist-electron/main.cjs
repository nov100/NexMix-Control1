var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// electron/main.ts
var import_electron = require("electron");
var import_node_child_process2 = require("node:child_process");
var import_node_fs2 = __toESM(require("node:fs"), 1);
var import_node_path2 = __toESM(require("node:path"), 1);
var import_node_readline = __toESM(require("node:readline"), 1);

// electron/equalizerApo.ts
var import_node_child_process = require("node:child_process");
var import_node_fs = __toESM(require("node:fs"), 1);
var import_node_path = __toESM(require("node:path"), 1);
var NEXMIX_FILENAME = "nexmix.txt";
var BACKUP_FILENAME = "config.nexmix.backup.txt";
var INCLUDE_LINE = "Include: nexmix.txt";
var INCLUDE_REGEX = /^\s*Include\s*:\s*nexmix\.txt\s*$/im;
var DEFAULT_BANDS = [
  { id: "low", label: "Low", color: "#22d3ee", type: "LSC", freq: 100, gain: 0, q: 0.71 },
  { id: "lomid", label: "LoMid", color: "#facc15", type: "PK", freq: 400, gain: 0, q: 1.41 },
  { id: "himid", label: "HiMid", color: "#f472b6", type: "PK", freq: 2500, gain: 0, q: 1.41 },
  { id: "high", label: "High", color: "#60a5fa", type: "HSC", freq: 8e3, gain: 0, q: 0.71 }
];
var lastAppliedAt = null;
var lastError = null;
var lastPermissionDenied = false;
function clamp(v, min, max) {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}
function calcAutoPreamp(bands) {
  const maxBoost = Math.max(0, ...bands.map((b) => b.gain));
  return maxBoost > 0 ? -Number(maxBoost.toFixed(1)) : 0;
}
function sanitizeBand(input, fallback) {
  const validType = input?.type === "LSC" || input?.type === "PK" || input?.type === "HSC" ? input.type : fallback.type;
  return {
    id: fallback.id,
    label: fallback.label,
    color: fallback.color,
    type: validType,
    freq: Math.round(clamp(typeof input?.freq === "number" ? input.freq : fallback.freq, 20, 2e4)),
    gain: Number(clamp(typeof input?.gain === "number" ? input.gain : fallback.gain, -15, 15).toFixed(1)),
    q: Number(clamp(typeof input?.q === "number" ? input.q : fallback.q, 0.3, 10).toFixed(2))
  };
}
function sanitizeEqState(input) {
  const raw = input && typeof input === "object" ? input : {};
  const rawBands = Array.isArray(raw.bands) ? raw.bands : [];
  const bands = [
    sanitizeBand(rawBands[0], DEFAULT_BANDS[0]),
    sanitizeBand(rawBands[1], DEFAULT_BANDS[1]),
    sanitizeBand(rawBands[2], DEFAULT_BANDS[2]),
    sanitizeBand(rawBands[3], DEFAULT_BANDS[3])
  ];
  const bypass = Boolean(raw.bypass);
  const preamp = bypass ? 0 : calcAutoPreamp(bands);
  return { bypass, preamp, bands };
}
function isPermissionError(err) {
  if (!err || typeof err !== "object") return false;
  const code = err.code;
  return code === "EACCES" || code === "EPERM" || code === "EROFS";
}
function formatPermissionErrorMessage(configDir) {
  return `\u0E44\u0E21\u0E48\u0E21\u0E35\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E4C\u0E40\u0E02\u0E35\u0E22\u0E19\u0E44\u0E1F\u0E25\u0E4C\u0E43\u0E19\u0E42\u0E1F\u0E25\u0E40\u0E14\u0E2D\u0E23\u0E4C Equalizer APO (${configDir}) \u2014 \u0E01\u0E23\u0E38\u0E13\u0E32\u0E04\u0E25\u0E34\u0E01\u0E02\u0E27\u0E32\u0E17\u0E35\u0E48 NexMix Control \u0E41\u0E25\u0E49\u0E27\u0E40\u0E25\u0E37\u0E2D\u0E01 "Run as administrator" \u0E2B\u0E23\u0E37\u0E2D\u0E40\u0E1B\u0E34\u0E14\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E4C\u0E41\u0E01\u0E49\u0E44\u0E02 (Write) \u0E43\u0E2B\u0E49\u0E42\u0E1F\u0E25\u0E40\u0E14\u0E2D\u0E23\u0E4C\u0E14\u0E31\u0E07\u0E01\u0E25\u0E48\u0E32\u0E27`;
}
function readRegistryInstallPath() {
  if (process.platform !== "win32") return null;
  try {
    const output = (0, import_node_child_process.execFileSync)(
      "reg",
      ["query", "HKLM\\SOFTWARE\\EqualizerAPO", "/v", "InstallPath"],
      { encoding: "utf8", windowsHide: true, timeout: 2e3 }
    );
    const match = output.match(/InstallPath\s+REG_(?:EXPAND_)?SZ\s+(.+)/i);
    if (match && match[1]) {
      return match[1].trim();
    }
  } catch {
  }
  return null;
}
function detectApoConfigDir() {
  if (process.platform !== "win32") return null;
  const candidates = [];
  const programFiles = process.env["ProgramFiles"];
  const programFilesX86 = process.env["ProgramFiles(x86)"];
  const localAppData = process.env["LOCALAPPDATA"];
  if (programFiles) candidates.push(import_node_path.default.join(programFiles, "EqualizerAPO", "config"));
  candidates.push("C:\\Program Files\\EqualizerAPO\\config");
  if (programFilesX86) candidates.push(import_node_path.default.join(programFilesX86, "EqualizerAPO", "config"));
  candidates.push("C:\\Program Files (x86)\\EqualizerAPO\\config");
  if (localAppData) candidates.push(import_node_path.default.join(localAppData, "Programs", "EqualizerAPO", "config"));
  const regInstall = readRegistryInstallPath();
  if (regInstall) {
    candidates.unshift(import_node_path.default.join(regInstall, "config"));
  }
  for (const dir of candidates) {
    try {
      if (import_node_fs.default.existsSync(dir) && import_node_fs.default.statSync(dir).isDirectory()) {
        return dir;
      }
    } catch {
    }
  }
  return null;
}
function formatNexMixTxt(eq) {
  const safe = sanitizeEqState(eq);
  const lines = [
    "# NexMix Control EQ (Auto-generated - device-wide output EQ)",
    "# Do not edit manually; changes are managed by NexMix Control."
  ];
  if (safe.bypass) {
    lines.push("# Status: BYPASS");
    lines.push("Preamp: 0 dB");
  } else {
    lines.push("# Status: ACTIVE");
    lines.push(`Preamp: ${safe.preamp.toFixed(1)} dB`);
  }
  const enabledFlag = safe.bypass ? "OFF" : "ON";
  for (const band of safe.bands) {
    const freqStr = `${Math.round(band.freq)} Hz`;
    const gainStr = `${band.gain.toFixed(1)} dB`;
    if (band.type === "PK") {
      lines.push(`Filter: ${enabledFlag} PK Fc ${freqStr} Gain ${gainStr} Q ${band.q.toFixed(2)}`);
    } else if (Math.abs(band.q - 0.71) > 0.02) {
      lines.push(`Filter: ${enabledFlag} ${band.type} Fc ${freqStr} Gain ${gainStr} Q ${band.q.toFixed(2)}`);
    } else {
      lines.push(`Filter: ${enabledFlag} ${band.type} Fc ${freqStr} Gain ${gainStr}`);
    }
  }
  return `${lines.join("\r\n")}\r
`;
}
function parseNexMixTxt(content) {
  try {
    const bypass = /#\s*Status:\s*BYPASS/i.test(content);
    const filterLines = content.split(/\r?\n/).map((line) => line.trim()).filter((line) => /^Filter:\s*(ON|OFF)\s+/i.test(line));
    if (filterLines.length < 4) return null;
    const parsedBands = DEFAULT_BANDS.map((fallback, idx) => {
      const line = filterLines[idx];
      if (!line) return { ...fallback };
      const match = line.match(
        /^Filter:\s*(?:ON|OFF)\s+(LSC|PK|HSC)\s+Fc\s+([0-9.]+)\s*Hz\s+Gain\s+([+-]?[0-9.]+)\s*dB(?:\s+Q\s+([0-9.]+))?/i
      );
      if (!match) return { ...fallback };
      const type = match[1].toUpperCase();
      const freq = Number.parseFloat(match[2]);
      const gain = Number.parseFloat(match[3]);
      const q = match[4] ? Number.parseFloat(match[4]) : fallback.q;
      return sanitizeBand({ type, freq, gain, q }, fallback);
    });
    const bands = parsedBands;
    return {
      bypass,
      preamp: bypass ? 0 : calcAutoPreamp(bands),
      bands
    };
  } catch {
    return null;
  }
}
function getApoStatus() {
  const configDir = detectApoConfigDir();
  if (!configDir) {
    return {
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
      lastAppliedAt,
      savedEq: null
    };
  }
  const configFile = import_node_path.default.join(configDir, "config.txt");
  const nexmixFile = import_node_path.default.join(configDir, NEXMIX_FILENAME);
  const backupFile = import_node_path.default.join(configDir, BACKUP_FILENAME);
  let hasIncludeLine = false;
  let hasBackup = false;
  let hasNexmixFile = false;
  let savedEq = null;
  let readError = lastError;
  try {
    hasBackup = import_node_fs.default.existsSync(backupFile);
    hasNexmixFile = import_node_fs.default.existsSync(nexmixFile);
    if (import_node_fs.default.existsSync(configFile)) {
      const cfgContent = import_node_fs.default.readFileSync(configFile, "utf8");
      hasIncludeLine = INCLUDE_REGEX.test(cfgContent);
    }
    if (hasNexmixFile) {
      const nexmixContent = import_node_fs.default.readFileSync(nexmixFile, "utf8");
      savedEq = parseNexMixTxt(nexmixContent);
    }
  } catch (err) {
    readError = isPermissionError(err) ? formatPermissionErrorMessage(configDir) : `\u0E44\u0E21\u0E48\u0E2A\u0E32\u0E21\u0E32\u0E23\u0E16\u0E2D\u0E48\u0E32\u0E19\u0E44\u0E1F\u0E25\u0E4C\u0E15\u0E31\u0E49\u0E07\u0E04\u0E48\u0E32 Equalizer APO \u0E44\u0E14\u0E49: ${err instanceof Error ? err.message : String(err)}`;
  }
  return {
    installed: true,
    configDir,
    configFile,
    nexmixFile,
    backupFile,
    hasIncludeLine,
    hasBackup,
    hasNexmixFile,
    permissionDenied: lastPermissionDenied,
    error: readError,
    lastAppliedAt,
    savedEq
  };
}
function applyApoEq(eqInput) {
  const configDir = detectApoConfigDir();
  if (!configDir) {
    lastError = "\u0E44\u0E21\u0E48\u0E1E\u0E1A\u0E01\u0E32\u0E23\u0E15\u0E34\u0E14\u0E15\u0E31\u0E49\u0E07 Equalizer APO \u0E1A\u0E19\u0E40\u0E04\u0E23\u0E37\u0E48\u0E2D\u0E07\u0E19\u0E35\u0E49";
    lastPermissionDenied = false;
    return getApoStatus();
  }
  const safeEq = sanitizeEqState(eqInput);
  const configFile = import_node_path.default.join(configDir, "config.txt");
  const nexmixFile = import_node_path.default.join(configDir, NEXMIX_FILENAME);
  const backupFile = import_node_path.default.join(configDir, BACKUP_FILENAME);
  try {
    const nexmixText = formatNexMixTxt(safeEq);
    import_node_fs.default.writeFileSync(nexmixFile, nexmixText, "utf8");
    if (import_node_fs.default.existsSync(configFile)) {
      const existing = import_node_fs.default.readFileSync(configFile, "utf8");
      if (!INCLUDE_REGEX.test(existing)) {
        if (!import_node_fs.default.existsSync(backupFile)) {
          import_node_fs.default.copyFileSync(configFile, backupFile);
        }
        const needsLeadingNewline = existing.length > 0 && !existing.endsWith("\n");
        const appended = `${existing}${needsLeadingNewline ? "\r\n" : ""}${INCLUDE_LINE}\r
`;
        import_node_fs.default.writeFileSync(configFile, appended, "utf8");
      }
    } else {
      import_node_fs.default.writeFileSync(configFile, `${INCLUDE_LINE}\r
`, "utf8");
    }
    lastAppliedAt = (/* @__PURE__ */ new Date()).toISOString();
    lastError = null;
    lastPermissionDenied = false;
  } catch (err) {
    if (isPermissionError(err)) {
      lastPermissionDenied = true;
      lastError = formatPermissionErrorMessage(configDir);
    } else {
      lastPermissionDenied = false;
      lastError = `\u0E1A\u0E31\u0E19\u0E17\u0E36\u0E01\u0E04\u0E48\u0E32 Equalizer APO \u0E44\u0E21\u0E48\u0E2A\u0E33\u0E40\u0E23\u0E47\u0E08: ${err instanceof Error ? err.message : String(err)}`;
    }
  }
  return getApoStatus();
}

// electron/main.ts
var DEFAULT_BOUNDS = {
  width: 1440,
  height: 900
};
var mainWindow = null;
var tray = null;
var bridgeProc = null;
var restartTimer = null;
var isQuitting = false;
var quitCompleted = false;
var quitPromise = null;
var restartAttempts = 0;
var bridgeStatus = "starting";
var lastBridgeError = null;
var lastMaster = null;
var lastDevices = {
  devices: [],
  selectedDeviceId: "",
  followDefault: true
};
var lastSessions = [];
var pendingSoloRestore = null;
var commandSeq = 0;
var pendingCommands = /* @__PURE__ */ new Map();
function getBoundsFile() {
  return import_node_path2.default.join(import_electron.app.getPath("userData"), "window-state.json");
}
function loadWindowBounds() {
  try {
    const filePath = getBoundsFile();
    if (!import_node_fs2.default.existsSync(filePath)) return DEFAULT_BOUNDS;
    const raw = import_node_fs2.default.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw);
    const width = typeof parsed.width === "number" && parsed.width >= 1280 ? parsed.width : DEFAULT_BOUNDS.width;
    const height = typeof parsed.height === "number" && parsed.height >= 720 ? parsed.height : DEFAULT_BOUNDS.height;
    return {
      width,
      height,
      x: typeof parsed.x === "number" ? parsed.x : void 0,
      y: typeof parsed.y === "number" ? parsed.y : void 0,
      isMaximized: Boolean(parsed.isMaximized)
    };
  } catch {
    return DEFAULT_BOUNDS;
  }
}
function saveWindowBounds(win) {
  try {
    const isMaximized = win.isMaximized();
    const bounds = isMaximized ? win.getNormalBounds() : win.getBounds();
    const payload = {
      width: Math.max(1280, bounds.width),
      height: Math.max(720, bounds.height),
      x: bounds.x,
      y: bounds.y,
      isMaximized
    };
    import_node_fs2.default.writeFileSync(getBoundsFile(), JSON.stringify(payload, null, 2), "utf8");
  } catch {
  }
}
function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}
function setBridgeStatus(status, errorMessage = null) {
  bridgeStatus = status;
  lastBridgeError = errorMessage;
  sendToRenderer("audio:status", {
    status,
    error: errorMessage,
    attempts: restartAttempts
  });
}
function resolveBridgeExecutable() {
  if (import_electron.app.isPackaged) {
    return import_node_path2.default.join(process.resourcesPath, "AudioBridge.exe");
  }
  return import_node_path2.default.join(__dirname, "../native/out/AudioBridge.exe");
}
function resolveIconPath() {
  if (import_electron.app.isPackaged) {
    return import_node_path2.default.join(process.resourcesPath, "icon.png");
  }
  return import_node_path2.default.join(__dirname, "../build/icon.png");
}
function sendBridgeCommand(payload) {
  if (!bridgeProc || bridgeProc.killed || !bridgeProc.stdin.writable) return;
  try {
    bridgeProc.stdin.write(`${JSON.stringify(payload)}
`);
  } catch {
  }
}
function flushSoloRestoreBeforeExit() {
  if (!pendingSoloRestore) return;
  const entries = Object.entries(pendingSoloRestore);
  pendingSoloRestore = null;
  for (const [id, muted] of entries) {
    sendBridgeCommand({ cmd: "setAppMute", id, muted: Boolean(muted) });
  }
}
function resolveAllPendingCommands(errorMessage) {
  for (const [reqId, pending] of pendingCommands.entries()) {
    clearTimeout(pending.timer);
    pending.resolve({ ok: false, error: errorMessage });
    pendingCommands.delete(reqId);
  }
}
function sendBridgeCommandWithResult(payload, timeoutMs = 5e3) {
  if (!bridgeProc || bridgeProc.killed || !bridgeProc.stdin.writable) {
    return Promise.resolve({
      ok: false,
      error: "\u0E44\u0E21\u0E48\u0E2A\u0E32\u0E21\u0E32\u0E23\u0E16\u0E40\u0E0A\u0E37\u0E48\u0E2D\u0E21\u0E15\u0E48\u0E2D\u0E23\u0E30\u0E1A\u0E1A\u0E40\u0E2A\u0E35\u0E22\u0E07 Windows \u0E44\u0E14\u0E49"
    });
  }
  commandSeq += 1;
  const reqId = `req_${commandSeq}_${Date.now()}`;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingCommands.delete(reqId);
      resolve({
        ok: false,
        error: "\u0E2B\u0E21\u0E14\u0E40\u0E27\u0E25\u0E32\u0E23\u0E2D\u0E01\u0E32\u0E23\u0E15\u0E2D\u0E1A\u0E01\u0E25\u0E31\u0E1A\u0E08\u0E32\u0E01\u0E23\u0E30\u0E1A\u0E1A\u0E40\u0E2A\u0E35\u0E22\u0E07 Windows"
      });
    }, timeoutMs);
    pendingCommands.set(reqId, { resolve, timer });
    try {
      bridgeProc.stdin.write(`${JSON.stringify({ ...payload, reqId })}
`);
    } catch {
      clearTimeout(timer);
      pendingCommands.delete(reqId);
      resolve({
        ok: false,
        error: "\u0E44\u0E21\u0E48\u0E2A\u0E32\u0E21\u0E32\u0E23\u0E16\u0E2A\u0E48\u0E07\u0E04\u0E33\u0E2A\u0E31\u0E48\u0E07\u0E44\u0E1B\u0E22\u0E31\u0E07\u0E23\u0E30\u0E1A\u0E1A\u0E40\u0E2A\u0E35\u0E22\u0E07 Windows \u0E44\u0E14\u0E49"
      });
    }
  });
}
function stopBridgeAsync(restoreSolo) {
  if (restartTimer) {
    clearTimeout(restartTimer);
    restartTimer = null;
  }
  resolveAllPendingCommands("\u0E01\u0E32\u0E23\u0E40\u0E0A\u0E37\u0E48\u0E2D\u0E21\u0E15\u0E48\u0E2D\u0E23\u0E30\u0E1A\u0E1A\u0E40\u0E2A\u0E35\u0E22\u0E07\u0E2B\u0E22\u0E38\u0E14\u0E17\u0E33\u0E07\u0E32\u0E19\u0E23\u0E30\u0E2B\u0E27\u0E48\u0E32\u0E07\u0E2A\u0E48\u0E07\u0E04\u0E33\u0E2A\u0E31\u0E48\u0E07");
  if (restoreSolo) {
    flushSoloRestoreBeforeExit();
  }
  const proc = bridgeProc;
  bridgeProc = null;
  if (!proc) return Promise.resolve();
  return new Promise((resolve) => {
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
    proc.once("exit", finish);
    const killTimer = setTimeout(() => {
      try {
        if (proc.exitCode === null && !proc.killed) {
          proc.kill();
        }
      } catch {
      }
      finish();
    }, 900);
    try {
      if (proc.stdin.writable) {
        proc.stdin.write(`${JSON.stringify({ cmd: "shutdown" })}
`);
        proc.stdin.end();
      } else {
        proc.kill();
      }
    } catch {
      try {
        proc.kill();
      } catch {
      }
      finish();
    }
  });
}
function scheduleBridgeRestart(reason) {
  if (isQuitting || restartTimer) return;
  restartAttempts += 1;
  const delayMs = Math.min(5e3, 700 * restartAttempts);
  setBridgeStatus("restarting", reason);
  restartTimer = setTimeout(() => {
    restartTimer = null;
    startBridge();
  }, delayMs);
}
function handleBridgeLine(line) {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    return;
  }
  const type = msg.type;
  if (type === "ready" || type === "master") {
    const payload = {
      volume: typeof msg.volume === "number" ? Math.max(0, Math.min(1, msg.volume)) : 0,
      muted: Boolean(msg.muted),
      deviceId: typeof msg.deviceId === "string" ? msg.deviceId : "",
      deviceName: typeof msg.deviceName === "string" ? msg.deviceName : "Default Output",
      followDefault: msg.followDefault !== false
    };
    lastMaster = payload;
    if (type === "ready") {
      restartAttempts = 0;
      setBridgeStatus("connected", null);
    }
    sendToRenderer("audio:master", payload);
  } else if (type === "devices") {
    const rawDevices = Array.isArray(msg.devices) ? msg.devices : [];
    const devices = rawDevices.filter((d) => Boolean(d) && typeof d === "object").map((d) => ({
      id: typeof d.id === "string" ? d.id : "",
      name: typeof d.name === "string" ? d.name : "Playback Device",
      isDefault: Boolean(d.isDefault)
    })).filter((d) => d.id.length > 0);
    lastDevices = {
      devices,
      selectedDeviceId: typeof msg.selectedDeviceId === "string" ? msg.selectedDeviceId : "",
      followDefault: msg.followDefault !== false
    };
    sendToRenderer("audio:devices", lastDevices);
  } else if (type === "sessions") {
    const rawSessions = Array.isArray(msg.sessions) ? msg.sessions : [];
    const sessions = rawSessions.filter((s) => Boolean(s) && typeof s === "object").map((s) => ({
      id: typeof s.id === "string" ? s.id : "",
      name: typeof s.name === "string" ? s.name : "App",
      icon: typeof s.icon === "string" && s.icon.startsWith("data:image/png;base64,") ? s.icon : null,
      isSystem: Boolean(s.isSystem),
      isActive: Boolean(s.isActive),
      volume: typeof s.volume === "number" ? Math.max(0, Math.min(1, s.volume)) : 1,
      muted: Boolean(s.muted),
      outputDeviceId: typeof s.outputDeviceId === "string" ? s.outputDeviceId : "",
      actualDeviceId: typeof s.actualDeviceId === "string" ? s.actualDeviceId : "",
      actualDeviceName: typeof s.actualDeviceName === "string" && s.actualDeviceName.length > 0 ? s.actualDeviceName : lastMaster?.deviceName ?? "Default Output",
      deviceMasterVolume: typeof s.deviceMasterVolume === "number" && Number.isFinite(s.deviceMasterVolume) ? Math.max(0, Math.min(1, s.deviceMasterVolume)) : lastMaster?.volume ?? 1,
      deviceMasterMuted: typeof s.deviceMasterMuted === "boolean" ? s.deviceMasterMuted : lastMaster?.muted ?? false,
      canSwitchOutput: s.canSwitchOutput !== false && !s.isSystem
    })).filter((s) => s.id.length > 0);
    lastSessions = sessions;
    sendToRenderer("audio:sessions", sessions);
  } else if (type === "commandResult") {
    const reqId = typeof msg.reqId === "string" ? msg.reqId : "";
    const pending = reqId ? pendingCommands.get(reqId) : void 0;
    if (pending) {
      clearTimeout(pending.timer);
      pendingCommands.delete(reqId);
      pending.resolve({
        ok: Boolean(msg.ok),
        error: typeof msg.error === "string" ? msg.error : null,
        id: typeof msg.id === "string" ? msg.id : void 0,
        deviceId: typeof msg.deviceId === "string" ? msg.deviceId : void 0
      });
    }
  } else if (type === "meter") {
    const apps = {};
    if (msg.apps && typeof msg.apps === "object") {
      for (const [k, v] of Object.entries(msg.apps)) {
        if (typeof v === "number" && Number.isFinite(v)) {
          apps[k] = Math.max(0, Math.min(1, v));
        }
      }
    }
    sendToRenderer("audio:meter", {
      left: typeof msg.left === "number" ? Math.max(0, Math.min(1, msg.left)) : 0,
      right: typeof msg.right === "number" ? Math.max(0, Math.min(1, msg.right)) : 0,
      apps
    });
  } else if (type === "visualizer") {
    const rawBands = Array.isArray(msg.bands) ? msg.bands : [];
    const rawWaveform = Array.isArray(msg.waveform) ? msg.waveform : [];
    const payload = {
      bands: rawBands.map((v) => typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0),
      waveform: rawWaveform.map((v) => typeof v === "number" && Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0),
      left: typeof msg.left === "number" && Number.isFinite(msg.left) ? Math.max(0, Math.min(1, msg.left)) : 0,
      right: typeof msg.right === "number" && Number.isFinite(msg.right) ? Math.max(0, Math.min(1, msg.right)) : 0
    };
    sendToRenderer("visualizer:data", payload);
  } else if (type === "visualizerStatus") {
    const payload = {
      active: Boolean(msg.active),
      deviceName: typeof msg.deviceName === "string" ? msg.deviceName : "",
      error: typeof msg.error === "string" ? msg.error : null
    };
    sendToRenderer("visualizer:status", payload);
  } else if (type === "error") {
    const message = typeof msg.message === "string" ? msg.message : "AudioBridge error";
    lastBridgeError = message;
    sendToRenderer("audio:error", { message });
  }
}
function startBridge() {
  if (isQuitting) return;
  if (process.platform !== "win32") {
    setBridgeStatus("error", "\u0E23\u0E2D\u0E07\u0E23\u0E31\u0E1A\u0E23\u0E30\u0E1A\u0E1A\u0E04\u0E27\u0E1A\u0E04\u0E38\u0E21\u0E40\u0E2A\u0E35\u0E22\u0E07\u0E40\u0E09\u0E1E\u0E32\u0E30 Windows 10 (64-bit) \u0E40\u0E17\u0E48\u0E32\u0E19\u0E31\u0E49\u0E19");
    return;
  }
  const exePath = resolveBridgeExecutable();
  if (!import_node_fs2.default.existsSync(exePath)) {
    setBridgeStatus("error", "\u0E44\u0E21\u0E48\u0E1E\u0E1A\u0E2A\u0E48\u0E27\u0E19\u0E1B\u0E23\u0E30\u0E01\u0E2D\u0E1A\u0E23\u0E30\u0E1A\u0E1A\u0E40\u0E2A\u0E35\u0E22\u0E07\u0E02\u0E2D\u0E07\u0E42\u0E1B\u0E23\u0E41\u0E01\u0E23\u0E21 \u0E01\u0E23\u0E38\u0E13\u0E32\u0E15\u0E34\u0E14\u0E15\u0E31\u0E49\u0E07 NexMix Control \u0E43\u0E2B\u0E21\u0E48\u0E2D\u0E35\u0E01\u0E04\u0E23\u0E31\u0E49\u0E07");
    return;
  }
  if (restartAttempts === 0) {
    setBridgeStatus("starting", null);
  }
  try {
    const proc = (0, import_node_child_process2.spawn)(exePath, [], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true
    });
    bridgeProc = proc;
    const rl = import_node_readline.default.createInterface({ input: proc.stdout });
    rl.on("line", handleBridgeLine);
    proc.stderr.on("data", (chunk) => {
      const text = chunk.toString("utf8").trim();
      if (text) {
        sendToRenderer("audio:error", { message: text });
      }
    });
    proc.on("error", () => {
      if (bridgeProc !== proc) return;
      bridgeProc = null;
      scheduleBridgeRestart("\u0E44\u0E21\u0E48\u0E2A\u0E32\u0E21\u0E32\u0E23\u0E16\u0E40\u0E23\u0E34\u0E48\u0E21\u0E23\u0E30\u0E1A\u0E1A\u0E40\u0E2A\u0E35\u0E22\u0E07 Windows \u0E44\u0E14\u0E49 \u0E01\u0E33\u0E25\u0E31\u0E07\u0E25\u0E2D\u0E07\u0E40\u0E0A\u0E37\u0E48\u0E2D\u0E21\u0E15\u0E48\u0E2D\u0E43\u0E2B\u0E21\u0E48...");
    });
    proc.on("exit", () => {
      rl.close();
      if (bridgeProc !== proc) return;
      bridgeProc = null;
      resolveAllPendingCommands("\u0E01\u0E32\u0E23\u0E40\u0E0A\u0E37\u0E48\u0E2D\u0E21\u0E15\u0E48\u0E2D\u0E23\u0E30\u0E1A\u0E1A\u0E40\u0E2A\u0E35\u0E22\u0E07\u0E2B\u0E22\u0E38\u0E14\u0E17\u0E33\u0E07\u0E32\u0E19\u0E23\u0E30\u0E2B\u0E27\u0E48\u0E32\u0E07\u0E2A\u0E48\u0E07\u0E04\u0E33\u0E2A\u0E31\u0E48\u0E07");
      if (!isQuitting) {
        scheduleBridgeRestart("\u0E01\u0E32\u0E23\u0E40\u0E0A\u0E37\u0E48\u0E2D\u0E21\u0E15\u0E48\u0E2D\u0E23\u0E30\u0E1A\u0E1A\u0E40\u0E2A\u0E35\u0E22\u0E07\u0E2B\u0E22\u0E38\u0E14\u0E17\u0E33\u0E07\u0E32\u0E19 \u0E01\u0E33\u0E25\u0E31\u0E07\u0E40\u0E0A\u0E37\u0E48\u0E2D\u0E21\u0E15\u0E48\u0E2D\u0E43\u0E2B\u0E21\u0E48...");
      }
    });
  } catch {
    scheduleBridgeRestart("\u0E40\u0E01\u0E34\u0E14\u0E02\u0E49\u0E2D\u0E1C\u0E34\u0E14\u0E1E\u0E25\u0E32\u0E14\u0E43\u0E19\u0E01\u0E32\u0E23\u0E40\u0E0A\u0E37\u0E48\u0E2D\u0E21\u0E15\u0E48\u0E2D\u0E23\u0E30\u0E1A\u0E1A\u0E40\u0E2A\u0E35\u0E22\u0E07 \u0E01\u0E33\u0E25\u0E31\u0E07\u0E25\u0E2D\u0E07\u0E43\u0E2B\u0E21\u0E48...");
  }
}
function sendWindowState() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("window:state", {
      isMaximized: mainWindow.isMaximized()
    });
  }
}
function showMainWindow() {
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
function destroyTray() {
  if (tray) {
    tray.destroy();
    tray = null;
  }
}
function createTray() {
  if (tray) return;
  const iconPath = resolveIconPath();
  const loadedIcon = import_node_fs2.default.existsSync(iconPath) ? import_electron.nativeImage.createFromPath(iconPath) : import_electron.nativeImage.createEmpty();
  tray = new import_electron.Tray(loadedIcon);
  tray.setToolTip("NexMix Control");
  const contextMenu = import_electron.Menu.buildFromTemplate([
    {
      label: "\u0E40\u0E1B\u0E34\u0E14\u0E2B\u0E19\u0E49\u0E32\u0E15\u0E48\u0E32\u0E07",
      click: () => {
        showMainWindow();
      }
    },
    { type: "separator" },
    {
      label: "\u0E2D\u0E2D\u0E01\u0E08\u0E32\u0E01\u0E42\u0E1B\u0E23\u0E41\u0E01\u0E23\u0E21",
      click: () => {
        void performGracefulQuit();
      }
    }
  ]);
  tray.setContextMenu(contextMenu);
  tray.on("click", () => {
    showMainWindow();
  });
  tray.on("double-click", () => {
    showMainWindow();
  });
}
function performGracefulQuit() {
  if (quitPromise) return quitPromise;
  isQuitting = true;
  if (mainWindow && !mainWindow.isDestroyed()) {
    saveWindowBounds(mainWindow);
  }
  quitPromise = (async () => {
    await stopBridgeAsync(true);
    destroyTray();
    quitCompleted = true;
    import_electron.app.quit();
  })();
  return quitPromise;
}
function createWindow() {
  const saved = loadWindowBounds();
  const iconPath = resolveIconPath();
  const windowIcon = import_node_fs2.default.existsSync(iconPath) ? iconPath : void 0;
  mainWindow = new import_electron.BrowserWindow({
    width: saved.width,
    height: saved.height,
    x: saved.x,
    y: saved.y,
    minWidth: 1280,
    minHeight: 720,
    frame: false,
    titleBarStyle: "hidden",
    backgroundColor: "#0b0e1a",
    icon: windowIcon,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: import_node_path2.default.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  if (saved.isMaximized) {
    mainWindow.maximize();
  }
  mainWindow.once("ready-to-show", () => {
    mainWindow?.show();
    sendToRenderer("audio:status", {
      status: bridgeStatus,
      error: lastBridgeError,
      attempts: restartAttempts
    });
    if (lastMaster) {
      sendToRenderer("audio:master", lastMaster);
    }
    if (lastDevices.devices.length > 0) {
      sendToRenderer("audio:devices", lastDevices);
    }
    if (lastSessions.length > 0) {
      sendToRenderer("audio:sessions", lastSessions);
    }
  });
  mainWindow.on("maximize", sendWindowState);
  mainWindow.on("unmaximize", sendWindowState);
  mainWindow.on("minimize", () => {
    sendBridgeCommand({ cmd: "stopVisualizer" });
    sendToRenderer("window:visibility", { visible: false });
  });
  mainWindow.on("hide", () => {
    sendBridgeCommand({ cmd: "stopVisualizer" });
    sendToRenderer("window:visibility", { visible: false });
  });
  mainWindow.on("restore", () => {
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
      sendToRenderer("window:visibility", { visible: true });
    }
  });
  mainWindow.on("show", () => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isMinimized()) {
      sendToRenderer("window:visibility", { visible: true });
    }
  });
  mainWindow.on("close", (event) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      saveWindowBounds(mainWindow);
    }
    if (!isQuitting) {
      event.preventDefault();
      sendBridgeCommand({ cmd: "stopVisualizer" });
      sendToRenderer("window:visibility", { visible: false });
      mainWindow?.hide();
    }
  });
  mainWindow.on("session-end", () => {
    void performGracefulQuit();
  });
  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl);
  } else {
    void mainWindow.loadFile(import_node_path2.default.join(__dirname, "../dist/index.html"));
  }
}
function registerIpcHandlers() {
  import_electron.ipcMain.handle("window:minimize", () => {
    mainWindow?.minimize();
  });
  import_electron.ipcMain.handle("window:toggle-maximize", () => {
    if (!mainWindow) return { isMaximized: false };
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
    return { isMaximized: mainWindow.isMaximized() };
  });
  import_electron.ipcMain.handle("window:close", () => {
    mainWindow?.close();
  });
  import_electron.ipcMain.handle("window:is-maximized", () => {
    return mainWindow?.isMaximized() ?? false;
  });
  import_electron.ipcMain.handle("audio:get-state", () => {
    return {
      status: bridgeStatus,
      error: lastBridgeError,
      master: lastMaster,
      devices: lastDevices,
      sessions: lastSessions
    };
  });
  import_electron.ipcMain.handle("audio:set-master-volume", (_event, volume) => {
    if (typeof volume === "number" && Number.isFinite(volume)) {
      const clamped = Math.max(0, Math.min(1, volume));
      sendBridgeCommand({ cmd: "setMasterVolume", volume: clamped });
    }
  });
  import_electron.ipcMain.handle("audio:set-master-mute", (_event, muted) => {
    sendBridgeCommand({ cmd: "setMasterMute", muted: Boolean(muted) });
  });
  import_electron.ipcMain.handle("audio:set-device", (_event, deviceId) => {
    sendBridgeCommand({ cmd: "setDevice", deviceId: typeof deviceId === "string" ? deviceId : "" });
  });
  import_electron.ipcMain.handle("audio:refresh-devices", () => {
    sendBridgeCommand({ cmd: "getDevices" });
  });
  import_electron.ipcMain.handle("audio:refresh-sessions", () => {
    sendBridgeCommand({ cmd: "getSessions" });
  });
  import_electron.ipcMain.handle(
    "audio:set-app-volume",
    (_event, id, volume) => {
      if (typeof id === "string" && typeof volume === "number" && Number.isFinite(volume)) {
        const clamped = Math.max(0, Math.min(1, volume));
        sendBridgeCommand({ cmd: "setAppVolume", id, volume: clamped });
      }
    }
  );
  import_electron.ipcMain.handle("audio:set-app-mute", (_event, id, muted) => {
    if (typeof id === "string") {
      sendBridgeCommand({ cmd: "setAppMute", id, muted: Boolean(muted) });
    }
  });
  import_electron.ipcMain.handle(
    "audio:set-app-output-device",
    (_event, id, deviceId) => {
      if (typeof id !== "string" || id.length === 0) {
        return { ok: false, error: "\u0E44\u0E21\u0E48\u0E1E\u0E1A\u0E23\u0E2B\u0E31\u0E2A\u0E42\u0E1B\u0E23\u0E41\u0E01\u0E23\u0E21\u0E17\u0E35\u0E48\u0E40\u0E25\u0E37\u0E2D\u0E01" };
      }
      const target = typeof deviceId === "string" ? deviceId : "";
      return sendBridgeCommandWithResult({
        cmd: "setAppOutputDevice",
        id,
        deviceId: target
      });
    }
  );
  import_electron.ipcMain.handle("audio:clear-all-app-output-devices", () => {
    return sendBridgeCommandWithResult({
      cmd: "clearAllAppOutputDevices"
    });
  });
  import_electron.ipcMain.handle(
    "audio:set-solo-backup",
    (_event, backup) => {
      if (backup && typeof backup === "object") {
        const clean = {};
        for (const [k, v] of Object.entries(backup)) {
          clean[k] = Boolean(v);
        }
        pendingSoloRestore = clean;
      } else {
        pendingSoloRestore = null;
      }
    }
  );
  import_electron.ipcMain.handle("audio:restart-bridge", async () => {
    restartAttempts = 0;
    await stopBridgeAsync(true);
    startBridge();
  });
  import_electron.ipcMain.handle("visualizer:start", () => {
    const visible = Boolean(
      mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized()
    );
    if (!visible) return;
    sendBridgeCommand({ cmd: "startVisualizer" });
  });
  import_electron.ipcMain.handle("visualizer:stop", () => {
    sendBridgeCommand({ cmd: "stopVisualizer" });
  });
  import_electron.ipcMain.handle("visualizer:is-visible", () => {
    return Boolean(
      mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized()
    );
  });
  import_electron.ipcMain.handle("eq:get-status", () => {
    return getApoStatus();
  });
  import_electron.ipcMain.handle("eq:apply", (_event, eqState) => {
    return applyApoEq(eqState);
  });
  import_electron.ipcMain.handle("app:get-version", () => {
    return import_electron.app.getVersion();
  });
}
var gotTheLock = import_electron.app.requestSingleInstanceLock();
if (!gotTheLock) {
  import_electron.app.quit();
} else {
  import_electron.app.on("second-instance", () => {
    showMainWindow();
  });
  import_electron.app.whenReady().then(() => {
    registerIpcHandlers();
    createWindow();
    createTray();
    startBridge();
    import_electron.app.on("activate", () => {
      showMainWindow();
    });
  });
  import_electron.app.on("before-quit", (event) => {
    if (quitCompleted) return;
    event.preventDefault();
    void performGracefulQuit();
  });
  import_electron.app.on("will-quit", () => {
    destroyTray();
  });
  import_electron.app.on("window-all-closed", () => {
    if (isQuitting) {
      import_electron.app.quit();
    }
  });
  process.on("SIGINT", () => {
    void performGracefulQuit();
  });
  process.on("SIGTERM", () => {
    void performGracefulQuit();
  });
}
