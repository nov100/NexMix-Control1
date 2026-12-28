# NexMix Control v1.0.0 — โปรแกรมควบคุมเสียง Windows 10 (64-bit)

โปรแกรมควบคุมเสียงบนเดสก์ท็อปสำหรับ Windows 10 (64-bit) พัฒนาด้วย **Electron + React + TypeScript** ทำงานร่วมกับโปรแกรมช่วยภาษา **C# (.NET 8) + NAudio** (`native/AudioBridge`) เพื่อควบคุม Windows Core Audio โดยตรง

---

## ความสามารถหลัก (v1.0.0)

- **Windows Master Output:** ควบคุมระดับเสียงหลัก (0–100%), **MUTE / UNMUTE**, มิเตอร์ **L/R Peak** จริง, ซิงก์สองทางกับ Windows และเลือกอุปกรณ์เสียงขาออกได้
- **Per-App Audio Channels:** ควบคุมระดับเสียง, **MUTE**, **SOLO** (+ `Clear Solo`) และดูมิเตอร์ Peak แยกรายโปรแกรมพร้อมไอคอนจาก `.exe` เรียงตามชื่อคงที่ (`System Sounds` อยู่ท้ายสุด)
- **4-Band Device-Wide EQ (Equalizer APO):** ปรับลากจุด 4 แบนด์, Preamp ติดลบอัตโนมัติ, `Flat`, `Bass`, `Vocal`, `Bypass`, `Reset` พร้อมสำรอง `config.txt` เป็น `config.nexmix.backup.txt` และเขียนค่าลง `nexmix.txt`
- **Profiles:** บันทึก, เรียกใช้, นำเข้า และส่งออกโปรไฟล์ (`.json`)
- **UI & Themes:** 3 ธีม (`Aurora`, `Sunset`, `Emerald`), โหมด **Max View** และแสดงเลขเวอร์ชันจาก `package.json` อัตโนมัติ

---

## การสร้างไฟล์ติดตั้ง `.exe` ผ่าน GitHub Actions

1. อัปโหลดไฟล์ทั้งหมดขึ้น GitHub repository
2. GitHub Actions (`.github/workflows/build.yml`) จะรันบน `windows-latest`:
   - ติดตั้ง Node.js LTS และ .NET 8 SDK
   - คอมไพล์ `native/AudioBridge` เป็นไฟล์เดียว `native/out/AudioBridge.exe` (self-contained `win-x64`)
   - รัน `npm install`, `npm run lint`, `npm run lint:electron`, `npm run build:icon`, `npm run build`, `npm run build:electron`
   - แพ็กโปรแกรมด้วย `electron-builder` (NSIS 64-bit) ได้ไฟล์ `release/NexMix-Control-Setup-1.0.0.exe`
3. ดาวน์โหลดไฟล์ติดตั้งจากแท็บ **Actions → Artifacts → `NexMix-Setup`**
