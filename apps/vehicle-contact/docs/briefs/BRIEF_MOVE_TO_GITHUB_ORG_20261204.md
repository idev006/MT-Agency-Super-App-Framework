# บรีฟ: ย้าย repo ไป GitHub Organization `p6-vehicle-contact` (เสร็จ 2026-12-04 — VC-ADR-085)

Owner 2026-12-04: "อยากได้แบบไม่มีค่าใช้จ่าย ตั้งค่าไม่ยุ่งยาก ไม่หมดอายุ เพราะต่อไปต้องเปลี่ยนคนดูแล" → เลือกชื่อองค์กร `p6-vehicle-contact`

**ผล 2026-12-04:** องค์กรสร้างแล้ว (Free, บังคับ 2FA แบบปลอดภัย) · WIF condition + สิทธิ์ SA ของ repo ใหม่ตั้งแล้ว · backend 0.9.124 รับ origin ใหม่ · repo ย้ายเป็น `p6-vehicle-contact/p6-vehicle-contact.github.io` (variables 6 ตัว + secrets 2 ตัวมาครบ, Pages = GitHub Actions) · #505 เว็บแอปอยู่ที่ราก (portal → `/portal/`, `/apps/vehicle-contact/frontend/` พากลับราก) · ruleset `protect-main` · #506 backend 0.9.125 รับเฉพาะ origin ใหม่ (deploy จาก repo ใหม่ผ่าน = WIF ใช้ได้; live suite 132/132 + DATA_PROOF) · ขั้น 4: เอา repo เก่าออกจาก attribute condition และสิทธิ์ SA แล้ว · ค่าใช้จ่าย 0

**ยังเหลือ (owner):** เข้าสู่ระบบที่เว็บใหม่ + ออก QR ใหม่แล้วสแกน; ถ้า 2FA ใช้ SMS ให้เปลี่ยนเป็นแอปหรือ passkey; เพิ่ม owner คนที่ 2 ขององค์กร

## ปัญหาตอนนี้
- หน้าเว็บอยู่ที่ `https://idev006.github.io/MT-Agency-Super-App-Framework/apps/vehicle-contact/frontend/` ที่อยู่นี้ผูกกับบัญชีส่วนตัว (`idev006`) ยาว และใช้ origin ร่วมกับเว็บอื่นของบัญชีนี้ (`beeedugames`)
- ลิงก์ใน QR สติกเกอร์และลิงก์แคมเปญคือ `<ที่อยู่เว็บ>#/q/<รหัส>` (`frontend/src/domain/qr/vehicle-qr-link.js`) — ที่อยู่ต้องไม่เปลี่ยนหลังพิมพ์สติกเกอร์จริง
- branch `main` ไม่มีการป้องกัน

## เป้าหมาย
- ที่อยู่เว็บถาวร: **`https://p6-vehicle-contact.github.io/`** (repo ชื่อ `p6-vehicle-contact.github.io` → GitHub เปิดเว็บที่ราก)
- ลิงก์สติกเกอร์: `https://p6-vehicle-contact.github.io/#/q/<รหัส>`
- ฟรี ไม่มีโดเมนให้ต่ออายุ เปลี่ยนคนดูแลได้โดยเพิ่ม/ถอด owner ขององค์กร

## สิ่งที่ย้ายไปเองและไม่ย้าย (GitHub Docs: Transferring a repository)
- ย้ายเอง: โค้ด ประวัติ commit, issues, PR, secrets, webhooks; ลิงก์ repo เดิม (github.com/…) redirect ไปที่ใหม่
- **ไม่ redirect: เว็บ GitHub Pages** — ที่อยู่เว็บเดิมตายทันทีหลังย้าย (QR ทดสอบที่พิมพ์แล้วใช้ไม่ได้ — ยังเป็นข้อมูลทดสอบ)
- ต้องตรวจหลังย้าย: Actions variables (`GCP_WIF_PROVIDER`, `GCP_DEPLOYER_SA`, `P6VC_*`) — เอกสารไม่ได้ระบุชัด ถ้าหายให้ตั้งใหม่จากรายการนี้

## ขั้นตอน (ทำตามลำดับ — ห้ามสลับ)

### ขั้น 0 — owner (ทำได้เลย)
1. เปิด 2FA ของบัญชี `idev006`
2. สร้างองค์กร: github.com → "+" → New organization → **Free** → ชื่อ `p6-vehicle-contact`
3. Organization → Settings → Authentication security → **Require two-factor authentication**
4. (ภายหลัง) เพิ่ม owner คนที่ 2 ขององค์กร เผื่อบัญชีหลักเข้าไม่ได้

### ขั้น 1 — ก่อนย้าย ให้ระบบรับได้ทั้งที่เก่าและที่ใหม่
- **owner (Google Cloud Console, project `mt-iam-core-2026`)** — ไม่มีขั้นนี้ deploy ทุกตัวจะล้มหลังย้าย:
  1. IAM & Admin → Workload Identity Federation → pool `github` → provider `p6vc-repo` → Attribute condition เปลี่ยนเป็น
     `assertion.repository in ['idev006/MT-Agency-Super-App-Framework', 'p6-vehicle-contact/p6-vehicle-contact.github.io'] && assertion.ref == 'refs/heads/main'`
  2. Service account `p6vc-github-deployer` → Permissions → Grant access → principal
     `principalSet://iam.googleapis.com/projects/46858005337/locations/global/workloadIdentityPools/github/attribute.repository/p6-vehicle-contact/p6-vehicle-contact.github.io`
     role **Workload Identity User**
- **Claude (PR + deploy backend):** ค่าเริ่มต้น origin ที่อนุญาต (`backend/cloudrun/frontend-gateway.mjs`) = ทั้ง `https://idev006.github.io` และ `https://p6-vehicle-contact.github.io`

### ขั้น 2 — owner ย้าย repo
1. repo → Settings → General → Danger zone → **Transfer** → `p6-vehicle-contact`
2. ในองค์กร: repo → Settings → เปลี่ยนชื่อเป็น `p6-vehicle-contact.github.io`
3. Settings → Pages → Source = **GitHub Actions** (ตรวจว่ายังเป็นค่านี้)
4. Organization → Settings → Third-party access: ถ้า GitHub CLI ถูกจำกัด ให้อนุญาต (Claude ใช้ `gh`)

### ขั้น 3 — Claude (PR หลังย้าย)
- workflow Pages: `VITE_BASE_PATH: /` และ `scripts/build-pages.mjs` วางหน้าเว็บที่ราก (หน้า portal ย้ายไป `/portal/`)
- `.mt-studio/project.yaml`, `scripts/gen-kanban.mjs`, เอกสาร: ชื่อ repo ใหม่; `git remote set-url`
- ตรวจ variables; ป้องกัน `main` (ต้องผ่าน PR + CI, ห้าม force push); CSP แบบ meta + กันฝังกรอบ; ลบอีเมลจริงออกจากเอกสาร
- พิสูจน์: เปิดเว็บที่ใหม่, เข้าสู่ระบบ, live suite ผ่าน core, deploy backend หนึ่งรอบ (พิสูจน์ WIF), ออก QR ใหม่แล้วสแกน

### ขั้น 4 — ปิดของเก่า
- เอา origin `https://idev006.github.io` ออกจากค่าที่อนุญาต และเอา repo เก่าออกจาก attribute condition / สิทธิ์ของ service account

## ย้อนกลับ
ก่อนขั้น 2: ไม่มีอะไรเปลี่ยนที่ผู้ใช้เห็น · หลังขั้น 2: transfer กลับมาที่ `idev006` และเปลี่ยนชื่อกลับ (ที่อยู่เว็บเดิมใช้ได้อีกครั้ง)

## ไม่เปลี่ยน
API, ข้อมูล, Firestore, Cloud Run, GAS, รหัสลับทั้งหมด
