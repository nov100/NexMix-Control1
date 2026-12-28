import { useEffect, useRef, useState } from 'react';
import { FolderOpen, Pencil, Save, Trash2, Upload } from 'lucide-react';
import { calcAutoPreamp, type EqBand, type EqState } from '../audio/eq';
import { useAudioStore, type ProfileAppSetting } from '../store';
import styles from './SubViews.module.css';

interface SavedProfile {
  id: string;
  name: string;
  savedAt: string;
  masterVolume: number;
  masterMuted: boolean;
  eq: EqState;
  apps?: ProfileAppSetting[];
}

type ConfirmDialogState =
  | { kind: 'load'; profile: SavedProfile }
  | { kind: 'delete'; profile: SavedProfile }
  | null;

const STORAGE_PROFILES_KEY = 'nexmix.profiles';

function loadProfiles(): SavedProfile[] {
  try {
    const raw = localStorage.getItem(STORAGE_PROFILES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isValidProfile).map(normalizeProfile) : [];
  } catch {
    return [];
  }
}

function saveProfiles(items: SavedProfile[]): void {
  try {
    localStorage.setItem(STORAGE_PROFILES_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

function isValidBand(value: unknown): value is EqBand {
  if (!value || typeof value !== 'object') return false;
  const b = value as Partial<EqBand>;
  return (
    typeof b.id === 'string' &&
    typeof b.label === 'string' &&
    typeof b.color === 'string' &&
    (b.type === 'LSC' || b.type === 'PK' || b.type === 'HSC') &&
    typeof b.freq === 'number' &&
    Number.isFinite(b.freq) &&
    typeof b.gain === 'number' &&
    Number.isFinite(b.gain) &&
    typeof b.q === 'number' &&
    Number.isFinite(b.q)
  );
}

function isValidAppSetting(value: unknown): value is ProfileAppSetting {
  if (!value || typeof value !== 'object') return false;
  const a = value as Partial<ProfileAppSetting>;
  return (
    typeof a.name === 'string' &&
    a.name.trim().length > 0 &&
    typeof a.volume === 'number' &&
    Number.isFinite(a.volume) &&
    typeof a.muted === 'boolean'
  );
}

function isValidProfile(value: unknown): value is SavedProfile {
  if (!value || typeof value !== 'object') return false;
  const p = value as Partial<SavedProfile>;
  const appsValid =
    p.apps === undefined || (Array.isArray(p.apps) && p.apps.every(isValidAppSetting));

  return (
    typeof p.id === 'string' &&
    typeof p.name === 'string' &&
    typeof p.savedAt === 'string' &&
    typeof p.masterVolume === 'number' &&
    Number.isFinite(p.masterVolume) &&
    typeof p.masterMuted === 'boolean' &&
    Boolean(p.eq) &&
    typeof p.eq === 'object' &&
    Array.isArray(p.eq?.bands) &&
    p.eq.bands.length === 4 &&
    p.eq.bands.every(isValidBand) &&
    appsValid
  );
}

function normalizeProfile(profile: SavedProfile): SavedProfile {
  const bypass = Boolean(profile.eq.bypass);
  const bands = profile.eq.bands.map((b) => ({ ...b })) as EqState['bands'];
  const apps = Array.isArray(profile.apps)
    ? profile.apps.map((a) => ({
        name: a.name.trim(),
        volume: Math.max(0, Math.min(1, a.volume)),
        muted: Boolean(a.muted),
      }))
    : undefined;

  return {
    id: profile.id,
    name: profile.name.trim() || 'โปรไฟล์',
    savedAt: profile.savedAt,
    masterVolume: Math.max(0, Math.min(1, profile.masterVolume)),
    masterMuted: Boolean(profile.masterMuted),
    eq: {
      bypass,
      preamp: bypass ? 0 : calcAutoPreamp(bands),
      bands,
    },
    ...(apps !== undefined ? { apps } : {}),
  };
}

export function ProfilesView() {
  const masterVolume = useAudioStore((s) => s.masterVolume);
  const masterMuted = useAudioStore((s) => s.masterMuted);
  const eq = useAudioStore((s) => s.eq);
  const sessions = useAudioStore((s) => s.sessions);
  const applyProfileSnapshot = useAudioStore((s) => s.applyProfileSnapshot);

  const [profiles, setProfiles] = useState<SavedProfile[]>(() => loadProfiles());
  const [profileName, setProfileName] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!confirmDialog) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConfirmDialog(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmDialog]);

  const executeLoadProfile = (profile: SavedProfile) => {
    const result = applyProfileSnapshot({
      masterVolume: profile.masterVolume,
      masterMuted: profile.masterMuted,
      eq: profile.eq,
      apps: profile.apps,
    });

    if (profile.apps && profile.apps.length > 0) {
      setFeedback(
        `เรียกใช้โปรไฟล์ "${profile.name}" แล้ว (Master + EQ, ปรับเสียงโปรแกรม ${result.matchedApps} ช่อง${
          result.skippedApps > 0 ? `, ข้าม ${result.skippedApps} โปรแกรมที่ไม่ได้เปิดอยู่` : ''
        })`
      );
    } else {
      setFeedback(`เรียกใช้โปรไฟล์ "${profile.name}" แล้ว (Master + EQ)`);
    }
    setConfirmDialog(null);
  };

  const executeDeleteProfile = (profile: SavedProfile) => {
    const nextList = profiles.filter((p) => p.id !== profile.id);
    setProfiles(nextList);
    saveProfiles(nextList);
    if (renamingId === profile.id) {
      setRenamingId(null);
      setRenameDraft('');
    }
    setConfirmDialog(null);
    setFeedback(`ลบโปรไฟล์ "${profile.name}" เรียบร้อยแล้ว`);
  };

  const handleSaveCurrent = () => {
    const cleanName = profileName.trim();
    if (!cleanName) {
      setFeedback('กรุณากรอกชื่อโปรไฟล์ก่อนบันทึก');
      return;
    }

    const seenNames = new Set<string>();
    const savedApps: ProfileAppSetting[] = [];
    for (const s of sessions) {
      const trimmed = s.name.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (seenNames.has(key)) continue;
      seenNames.add(key);
      savedApps.push({
        name: trimmed,
        volume: Math.max(0, Math.min(1, s.volume)),
        muted: Boolean(s.muted),
      });
    }

    const nextProfile: SavedProfile = {
      id: `${Date.now()}`,
      name: cleanName,
      savedAt: new Date().toLocaleString('th-TH'),
      masterVolume: Math.max(0, Math.min(1, masterVolume)),
      masterMuted,
      eq: {
        bypass: eq.bypass,
        preamp: eq.bypass ? 0 : calcAutoPreamp(eq.bands),
        bands: eq.bands.map((b) => ({ ...b })) as EqState['bands'],
      },
      apps: savedApps,
    };

    const nextList = [nextProfile, ...profiles];
    setProfiles(nextList);
    saveProfiles(nextList);
    setProfileName('');
    setFeedback(
      `บันทึกโปรไฟล์ "${cleanName}" แล้ว (Master + EQ + โปรแกรม ${savedApps.length} ช่อง)`
    );
  };

  const startRename = (profile: SavedProfile) => {
    setRenamingId(profile.id);
    setRenameDraft(profile.name);
  };

  const cancelRename = () => {
    setRenamingId(null);
    setRenameDraft('');
  };

  const commitRename = (profile: SavedProfile) => {
    const clean = renameDraft.trim();
    if (!clean) {
      setFeedback('ชื่อโปรไฟล์ต้องไม่เป็นค่าว่าง');
      return;
    }
    const nextList = profiles.map((p) => (p.id === profile.id ? { ...p, name: clean } : p));
    setProfiles(nextList);
    saveProfiles(nextList);
    setRenamingId(null);
    setRenameDraft('');
    setFeedback(`เปลี่ยนชื่อโปรไฟล์เป็น "${clean}" แล้ว`);
  };

  const handleExportJson = (profile: SavedProfile) => {
    const blob = new Blob([JSON.stringify(profile, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${profile.name.replace(/[\\/:*?"<>|]/g, '_') || 'nexmix-profile'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!isValidProfile(parsed)) {
          setFeedback('รูปแบบไฟล์โปรไฟล์ไม่ถูกต้อง');
          return;
        }
        const normalized = normalizeProfile(parsed);
        const imported: SavedProfile = {
          ...normalized,
          id: `${Date.now()}`,
          savedAt: new Date().toLocaleString('th-TH'),
        };
        const nextList = [imported, ...profiles];
        setProfiles(nextList);
        saveProfiles(nextList);
        setFeedback(
          `นำเข้าโปรไฟล์ "${imported.name}" แล้ว${
            imported.apps ? ` (รวมเสียงโปรแกรม ${imported.apps.length} ช่อง)` : ' (Master + EQ)'
          }`
        );
      } catch {
        setFeedback('ไม่สามารถอ่านไฟล์ JSON ได้');
      }
    };
    reader.readAsText(file, 'utf8');
  };

  return (
    <main className={styles.page}>
      <div className={styles.pageHeader}>
        <div>
          <h1 className={styles.pageTitle}>โปรไฟล์เสียง (Profiles)</h1>
          <p className={styles.pageDesc}>
            บันทึก นำเข้า และส่งออกค่า Master, 4-Band EQ และระดับเสียง/Mute รายโปรแกรมเป็นไฟล์ JSON
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <input
            type="text"
            value={profileName}
            onChange={(e) => setProfileName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSaveCurrent();
            }}
            placeholder="ชื่อโปรไฟล์..."
            className={styles.profileInput}
          />
          <button
            type="button"
            className="studio-btn"
            onClick={handleSaveCurrent}
            style={{
              height: '34px',
              padding: '0 12px',
              fontSize: '12px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <Save size={14} />
            บันทึกค่าปัจจุบัน
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportJson}
            style={{ display: 'none' }}
          />
          <button
            type="button"
            className="studio-btn"
            onClick={() => fileInputRef.current?.click()}
            style={{
              height: '34px',
              padding: '0 12px',
              fontSize: '12px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <Upload size={14} />
            นำเข้า (.json)
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className="studio-panel"
          style={{ padding: '8px 12px', fontSize: '12px', color: 'var(--text-primary)' }}
          role="status"
        >
          {feedback}
        </div>
      )}

      <section className={`studio-panel ${styles.card}`}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <FolderOpen size={16} color="var(--accent-b)" />
          <h2 className={styles.cardTitle}>โปรไฟล์ที่บันทึกไว้</h2>
        </div>

        {profiles.length === 0 ? (
          <div className={styles.emptyMetersBox} style={{ minHeight: '140px' }}>
            ยังไม่มีโปรไฟล์ที่บันทึกไว้ กรอกชื่อด้านบนแล้วกด &quot;บันทึกค่าปัจจุบัน&quot; หรือนำเข้าไฟล์ .json
          </div>
        ) : (
          <table className={styles.table}>
            <thead>
              <tr>
                <th>ชื่อโปรไฟล์</th>
                <th>Master</th>
                <th>โปรแกรม</th>
                <th>EQ</th>
                <th>บันทึกเมื่อ</th>
                <th style={{ width: '290px' }}>การทำงาน</th>
              </tr>
            </thead>
            <tbody>
              {profiles.map((item) => {
                const isRenaming = renamingId === item.id;
                const appSummary = item.apps
                  ? `${item.apps.length} โปรแกรม`
                  : 'ไม่ระบุ';
                const appTooltip = item.apps && item.apps.length > 0
                  ? item.apps
                      .map((a) => `${a.name}: ${Math.round(a.volume * 100)}%${a.muted ? ' (MUTED)' : ''}`)
                      .join('\n')
                  : 'โปรไฟล์รูปแบบเดิม (บันทึกเฉพาะ Master และ EQ)';

                return (
                  <tr key={item.id}>
                    <td style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                      {isRenaming ? (
                        <div className={styles.renameRow}>
                          <input
                            type="text"
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitRename(item);
                              if (e.key === 'Escape') cancelRename();
                            }}
                            autoFocus
                            className={styles.renameInput}
                            aria-label="ชื่อโปรไฟล์ใหม่"
                          />
                          <button
                            type="button"
                            className="studio-btn"
                            onClick={() => commitRename(item)}
                            style={{ height: '26px', padding: '0 8px', fontSize: '11px' }}
                          >
                            บันทึก
                          </button>
                          <button
                            type="button"
                            className="studio-btn"
                            onClick={cancelRename}
                            style={{ height: '26px', padding: '0 8px', fontSize: '11px' }}
                          >
                            ยกเลิก
                          </button>
                        </div>
                      ) : (
                        item.name
                      )}
                    </td>
                    <td className="tabular-mono" style={{ color: 'var(--text-secondary)' }}>
                      {Math.round(item.masterVolume * 100)}% {item.masterMuted ? '(MUTED)' : ''}
                    </td>
                    <td style={{ color: 'var(--text-secondary)' }} title={appTooltip}>
                      {appSummary}
                    </td>
                    <td style={{ color: 'var(--text-secondary)' }}>
                      {item.eq.bypass ? 'BYPASSED' : `Preamp ${item.eq.preamp.toFixed(1)} dB`}
                    </td>
                    <td style={{ color: 'var(--text-muted)' }}>{item.savedAt}</td>
                    <td>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="studio-btn"
                          onClick={() => setConfirmDialog({ kind: 'load', profile: item })}
                          style={{ height: '26px', padding: '0 10px', fontSize: '11px' }}
                        >
                          เรียกใช้
                        </button>
                        <button
                          type="button"
                          className="studio-btn"
                          onClick={() => startRename(item)}
                          title={`เปลี่ยนชื่อโปรไฟล์ ${item.name}`}
                          style={{
                            height: '26px',
                            padding: '0 8px',
                            fontSize: '11px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                          }}
                        >
                          <Pencil size={11} />
                          เปลี่ยนชื่อ
                        </button>
                        <button
                          type="button"
                          className="studio-btn"
                          onClick={() => handleExportJson(item)}
                          style={{ height: '26px', padding: '0 8px', fontSize: '11px' }}
                        >
                          ส่งออก
                        </button>
                        <button
                          type="button"
                          className="studio-btn"
                          onClick={() => setConfirmDialog({ kind: 'delete', profile: item })}
                          title={`ลบโปรไฟล์ ${item.name}`}
                          aria-label={`ลบโปรไฟล์ ${item.name}`}
                          style={{
                            height: '26px',
                            padding: '0 7px',
                            display: 'inline-flex',
                            alignItems: 'center',
                          }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      {confirmDialog && (
        <div
          className={styles.modalBackdrop}
          role="dialog"
          aria-modal="true"
          aria-labelledby="profile-confirm-title"
          onClick={() => setConfirmDialog(null)}
        >
          <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
            <h2 id="profile-confirm-title" className={styles.modalTitle}>
              {confirmDialog.kind === 'load'
                ? 'ยืนยันการเรียกใช้โปรไฟล์'
                : 'ยืนยันการลบโปรไฟล์'}
            </h2>
            <p className={styles.modalDesc}>
              {confirmDialog.kind === 'load' ? (
                <>
                  ต้องการเรียกใช้โปรไฟล์ <strong>&quot;{confirmDialog.profile.name}&quot;</strong> หรือไม่?
                  ระบบจะปรับค่า Master และ 4-Band EQ
                  {confirmDialog.profile.apps && confirmDialog.profile.apps.length > 0
                    ? ` รวมถึงระดับเสียงและ Mute ของโปรแกรมที่เปิดอยู่ (จับคู่จากชื่อทั้งหมด ${confirmDialog.profile.apps.length} โปรแกรม โปรแกรมที่ไม่ได้เปิดอยู่จะถูกข้าม)`
                    : ' (โปรไฟล์นี้ไม่มีข้อมูลเสียงรายโปรแกรม)'}
                </>
              ) : (
                <>
                  ต้องการลบโปรไฟล์ <strong>&quot;{confirmDialog.profile.name}&quot;</strong> ใช่หรือไม่?
                  การลบนี้ไม่สามารถย้อนกลับได้
                </>
              )}
            </p>
            <div className={styles.modalActions}>
              <button
                type="button"
                className="studio-btn"
                onClick={() => setConfirmDialog(null)}
                style={{ height: '32px', padding: '0 14px', fontSize: '12px' }}
              >
                ยกเลิก
              </button>
              {confirmDialog.kind === 'load' ? (
                <button
                  type="button"
                  className="studio-btn"
                  onClick={() => executeLoadProfile(confirmDialog.profile)}
                  style={{
                    height: '32px',
                    padding: '0 14px',
                    fontSize: '12px',
                    borderColor: 'var(--accent-b)',
                  }}
                >
                  ยืนยันเรียกใช้
                </button>
              ) : (
                <button
                  type="button"
                  className={`studio-btn ${styles.dangerBtn}`}
                  onClick={() => executeDeleteProfile(confirmDialog.profile)}
                  style={{ height: '32px', padding: '0 14px', fontSize: '12px' }}
                >
                  ยืนยันลบ
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
