/**
 * Equalizer APO integration for NexMix Control.
 *
 * Safety guarantees:
 * - Detects Equalizer APO installation path (Program Files, x86, LocalAppData, or Registry).
 * - Never deletes or alters any existing line in config.txt.
 * - Creates a one-time backup (config.nexmix.backup.txt) before adding "Include: nexmix.txt".
 * - Writes NexMix EQ bands exclusively to nexmix.txt with automatic negative Preamp headroom.
 * - Returns clear Thai error messages on permission failures (EACCES / EPERM).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export type EqFilterCode = 'LSC' | 'PK' | 'HSC';

export interface EqBand {
  id: string;
  label: string;
  color: string;
  type: EqFilterCode;
  freq: number; // Hz (20..20000)
  gain: number; // dB (-15..+15)
  q: number; // 0.3..10
}

export interface EqState {
  bypass: boolean;
  preamp: number; // dB (auto negative for headroom)
  bands: [EqBand, EqBand, EqBand, EqBand];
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

const NEXMIX_FILENAME = 'nexmix.txt';
const BACKUP_FILENAME = 'config.nexmix.backup.txt';
const INCLUDE_LINE = 'Include: nexmix.txt';
const INCLUDE_REGEX = /^\s*Include\s*:\s*nexmix\.txt\s*$/im;

const DEFAULT_BANDS: [EqBand, EqBand, EqBand, EqBand] = [
  { id: 'low', label: 'Low', color: '#22d3ee', type: 'LSC', freq: 100, gain: 0, q: 0.71 },
  { id: 'lomid', label: 'LoMid', color: '#facc15', type: 'PK', freq: 400, gain: 0, q: 1.41 },
  { id: 'himid', label: 'HiMid', color: '#f472b6', type: 'PK', freq: 2500, gain: 0, q: 1.41 },
  { id: 'high', label: 'High', color: '#60a5fa', type: 'HSC', freq: 8000, gain: 0, q: 0.71 },
];

let lastAppliedAt: string | null = null;
let lastError: string | null = null;
let lastPermissionDenied = false;

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function calcAutoPreamp(bands: EqBand[]): number {
  const maxBoost = Math.max(0, ...bands.map((b) => b.gain));
  return maxBoost > 0 ? -Number(maxBoost.toFixed(1)) : 0;
}

function sanitizeBand(input: Partial<EqBand> | undefined, fallback: EqBand): EqBand {
  const validType: EqFilterCode =
    input?.type === 'LSC' || input?.type === 'PK' || input?.type === 'HSC'
      ? input.type
      : fallback.type;

  return {
    id: fallback.id,
    label: fallback.label,
    color: fallback.color,
    type: validType,
    freq: Math.round(clamp(typeof input?.freq === 'number' ? input.freq : fallback.freq, 20, 20000)),
    gain: Number(clamp(typeof input?.gain === 'number' ? input.gain : fallback.gain, -15, 15).toFixed(1)),
    q: Number(clamp(typeof input?.q === 'number' ? input.q : fallback.q, 0.3, 10).toFixed(2)),
  };
}

export function sanitizeEqState(input: unknown): EqState {
  const raw = (input && typeof input === 'object' ? input : {}) as Partial<EqState>;
  const rawBands = Array.isArray(raw.bands) ? raw.bands : [];
  const bands: [EqBand, EqBand, EqBand, EqBand] = [
    sanitizeBand(rawBands[0], DEFAULT_BANDS[0]),
    sanitizeBand(rawBands[1], DEFAULT_BANDS[1]),
    sanitizeBand(rawBands[2], DEFAULT_BANDS[2]),
    sanitizeBand(rawBands[3], DEFAULT_BANDS[3]),
  ];
  const bypass = Boolean(raw.bypass);
  const preamp = bypass ? 0 : calcAutoPreamp(bands);
  return { bypass, preamp, bands };
}

function isPermissionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as NodeJS.ErrnoException).code;
  return code === 'EACCES' || code === 'EPERM' || code === 'EROFS';
}

function formatPermissionErrorMessage(configDir: string): string {
  return `ไม่มีสิทธิ์เขียนไฟล์ในโฟลเดอร์ Equalizer APO (${configDir}) — กรุณาคลิกขวาที่ NexMix Control แล้วเลือก "Run as administrator" หรือเปิดสิทธิ์แก้ไข (Write) ให้โฟลเดอร์ดังกล่าว`;
}

function readRegistryInstallPath(): string | null {
  if (process.platform !== 'win32') return null;
  try {
    const output = execFileSync(
      'reg',
      ['query', 'HKLM\\SOFTWARE\\EqualizerAPO', '/v', 'InstallPath'],
      { encoding: 'utf8', windowsHide: true, timeout: 2000 }
    );
    const match = output.match(/InstallPath\s+REG_(?:EXPAND_)?SZ\s+(.+)/i);
    if (match && match[1]) {
      return match[1].trim();
    }
  } catch {
    // Registry key missing or unreadable
  }
  return null;
}

export function detectApoConfigDir(): string | null {
  if (process.platform !== 'win32') return null;

  const candidates: string[] = [];
  const programFiles = process.env['ProgramFiles'];
  const programFilesX86 = process.env['ProgramFiles(x86)'];
  const localAppData = process.env['LOCALAPPDATA'];

  if (programFiles) candidates.push(path.join(programFiles, 'EqualizerAPO', 'config'));
  candidates.push('C:\\Program Files\\EqualizerAPO\\config');

  if (programFilesX86) candidates.push(path.join(programFilesX86, 'EqualizerAPO', 'config'));
  candidates.push('C:\\Program Files (x86)\\EqualizerAPO\\config');

  if (localAppData) candidates.push(path.join(localAppData, 'Programs', 'EqualizerAPO', 'config'));

  const regInstall = readRegistryInstallPath();
  if (regInstall) {
    candidates.unshift(path.join(regInstall, 'config'));
  }

  for (const dir of candidates) {
    try {
      if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
        return dir;
      }
    } catch {
      // Ignore unreadable candidate path
    }
  }

  return null;
}

export function formatNexMixTxt(eq: EqState): string {
  const safe = sanitizeEqState(eq);
  const lines: string[] = [
    '# NexMix Control EQ (Auto-generated - device-wide output EQ)',
    '# Do not edit manually; changes are managed by NexMix Control.',
  ];

  if (safe.bypass) {
    lines.push('# Status: BYPASS');
    lines.push('Preamp: 0 dB');
  } else {
    lines.push('# Status: ACTIVE');
    lines.push(`Preamp: ${safe.preamp.toFixed(1)} dB`);
  }

  const enabledFlag = safe.bypass ? 'OFF' : 'ON';
  for (const band of safe.bands) {
    const freqStr = `${Math.round(band.freq)} Hz`;
    const gainStr = `${band.gain.toFixed(1)} dB`;
    if (band.type === 'PK') {
      lines.push(`Filter: ${enabledFlag} PK Fc ${freqStr} Gain ${gainStr} Q ${band.q.toFixed(2)}`);
    } else if (Math.abs(band.q - 0.71) > 0.02) {
      lines.push(`Filter: ${enabledFlag} ${band.type} Fc ${freqStr} Gain ${gainStr} Q ${band.q.toFixed(2)}`);
    } else {
      lines.push(`Filter: ${enabledFlag} ${band.type} Fc ${freqStr} Gain ${gainStr}`);
    }
  }

  return `${lines.join('\r\n')}\r\n`;
}

export function parseNexMixTxt(content: string): EqState | null {
  try {
    const bypass = /#\s*Status:\s*BYPASS/i.test(content);
    const filterLines = content
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => /^Filter:\s*(ON|OFF)\s+/i.test(line));

    if (filterLines.length < 4) return null;

    const parsedBands: EqBand[] = DEFAULT_BANDS.map((fallback, idx) => {
      const line = filterLines[idx];
      if (!line) return { ...fallback };
      const match = line.match(
        /^Filter:\s*(?:ON|OFF)\s+(LSC|PK|HSC)\s+Fc\s+([0-9.]+)\s*Hz\s+Gain\s+([+-]?[0-9.]+)\s*dB(?:\s+Q\s+([0-9.]+))?/i
      );
      if (!match) return { ...fallback };
      const type = match[1].toUpperCase() as EqFilterCode;
      const freq = Number.parseFloat(match[2]);
      const gain = Number.parseFloat(match[3]);
      const q = match[4] ? Number.parseFloat(match[4]) : fallback.q;
      return sanitizeBand({ type, freq, gain, q }, fallback);
    });

    const bands = parsedBands as [EqBand, EqBand, EqBand, EqBand];
    return {
      bypass,
      preamp: bypass ? 0 : calcAutoPreamp(bands),
      bands,
    };
  } catch {
    return null;
  }
}

export function getApoStatus(): ApoStatusInfo {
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
      savedEq: null,
    };
  }

  const configFile = path.join(configDir, 'config.txt');
  const nexmixFile = path.join(configDir, NEXMIX_FILENAME);
  const backupFile = path.join(configDir, BACKUP_FILENAME);

  let hasIncludeLine = false;
  let hasBackup = false;
  let hasNexmixFile = false;
  let savedEq: EqState | null = null;
  let readError: string | null = lastError;

  try {
    hasBackup = fs.existsSync(backupFile);
    hasNexmixFile = fs.existsSync(nexmixFile);

    if (fs.existsSync(configFile)) {
      const cfgContent = fs.readFileSync(configFile, 'utf8');
      hasIncludeLine = INCLUDE_REGEX.test(cfgContent);
    }

    if (hasNexmixFile) {
      const nexmixContent = fs.readFileSync(nexmixFile, 'utf8');
      savedEq = parseNexMixTxt(nexmixContent);
    }
  } catch (err) {
    readError = isPermissionError(err)
      ? formatPermissionErrorMessage(configDir)
      : `ไม่สามารถอ่านไฟล์ตั้งค่า Equalizer APO ได้: ${err instanceof Error ? err.message : String(err)}`;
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
    savedEq,
  };
}

export function applyApoEq(eqInput: unknown): ApoStatusInfo {
  const configDir = detectApoConfigDir();
  if (!configDir) {
    lastError = 'ไม่พบการติดตั้ง Equalizer APO บนเครื่องนี้';
    lastPermissionDenied = false;
    return getApoStatus();
  }

  const safeEq = sanitizeEqState(eqInput);
  const configFile = path.join(configDir, 'config.txt');
  const nexmixFile = path.join(configDir, NEXMIX_FILENAME);
  const backupFile = path.join(configDir, BACKUP_FILENAME);

  try {
    // 1. Write nexmix.txt first with NexMix's 4-band device-wide EQ
    const nexmixText = formatNexMixTxt(safeEq);
    fs.writeFileSync(nexmixFile, nexmixText, 'utf8');

    // 2. Ensure config.txt includes nexmix.txt ONCE, backing up the original first
    if (fs.existsSync(configFile)) {
      const existing = fs.readFileSync(configFile, 'utf8');
      if (!INCLUDE_REGEX.test(existing)) {
        if (!fs.existsSync(backupFile)) {
          fs.copyFileSync(configFile, backupFile);
        }
        const needsLeadingNewline = existing.length > 0 && !existing.endsWith('\n');
        const appended = `${existing}${needsLeadingNewline ? '\r\n' : ''}${INCLUDE_LINE}\r\n`;
        fs.writeFileSync(configFile, appended, 'utf8');
      }
    } else {
      fs.writeFileSync(configFile, `${INCLUDE_LINE}\r\n`, 'utf8');
    }

    lastAppliedAt = new Date().toISOString();
    lastError = null;
    lastPermissionDenied = false;
  } catch (err) {
    if (isPermissionError(err)) {
      lastPermissionDenied = true;
      lastError = formatPermissionErrorMessage(configDir);
    } else {
      lastPermissionDenied = false;
      lastError = `บันทึกค่า Equalizer APO ไม่สำเร็จ: ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  return getApoStatus();
}
