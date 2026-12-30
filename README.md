# Sunrise Care Hospital HMIS

A full-stack-style **Hospital Management Information System** for Indian hospitals, built as a portfolio project to show how I turn a large real-world requirements document into working software. It covers registration, OPD, billing with GST, pharmacy and audit, with Indian compliance rules (GST 2.0, Schedule H/H1/X, DPDP-style privacy) enforced in code.

> **Demo only: all data is synthetic. Do not enter real patient data.**

**Live demo:** https://sunrise-care-hmis.vercel.app

![Login](docs/screenshots/login.png)
![Doctor workbench](docs/screenshots/doctor.png)
![Billing](docs/screenshots/billing.png)
![Pharmacy](docs/screenshots/pharmacy.png)

## Tech stack

React 19, TypeScript, Vite, Tailwind CSS, React Router, Zod, Vitest, installable PWA with an encrypted offline outbox (Web Crypto AES-GCM). All data access goes through one async service layer (`src/services/api.ts`) so a real backend can replace the in-memory store without changing the UI.

## Quick start

```bash
# Node 20 or newer
npm ci
npm run dev      # http://localhost:3000
npm test         # unit and service tests
npm run lint     # TypeScript type-check
npm run build    # production build
```

## What this project demonstrates

- Turning a long requirements document into a scoped MVP and a phased roadmap
- Role-based access control enforced in the service layer, audit logging, break-glass access with expiry and review
- Billing correctness: date-effective GST rules, immutable invoices, credit and debit notes with proportional tax
- Pharmacy safety: FEFO batch selection, Schedule H/H1/X rules, verified prescriptions, all-or-nothing transactions
- Offline-first design with an encrypted outbox and idempotent sync
- Accessibility, responsive UI and guided demo scenarios

## Production roadmap

This demo keeps data in browser memory and uses a passwordless role switcher. A production version would add:

1. Express API with MongoDB (or PostgreSQL), with the same service functions behind REST endpoints
2. Real authentication: hashed passwords, short-lived access tokens, `httpOnly` refresh cookies, MFA for admins
3. Server-side enforcement of every rule already coded in the service layer, plus real SMS or TOTP for supervisor approval
4. ABDM, NHCX and PM-JAY integrations, DPDP consent and rights workflows, and a CERT-In empanelled security audit
5. Browser end-to-end tests and a CI deployment pipeline

## License

MIT. See [LICENSE](LICENSE).

---

# Sunrise Care Hospital — HMIS (Synthetic Demo)

A web-based Hospital Management Information System (HMIS) demo built for a fictional 50-bed Indian hospital (**Sunrise Care Hospital**). Every record is 100% synthetic (`isSynthetic: true`) with relative dates anchored to the current day so the demo always looks fresh.

> **Demo only: do not enter real patient data**

---

## Guided Demo Flow

1. **Sign in (`/login`)**: Choose one of 6 role cards with plain-language descriptions (passwordless demo switcher) or click **"Take the 2-minute tour"** to jump straight to `/demo-scenarios`.
2. **Role Home (`/home`)**: Each role opens to a focused landing page showing live **"Today"** counters and large one-tap task cards scoped strictly to that role.
3. **Global Search (`Ctrl+K`) & Demo Guide**: Press `Ctrl+K` (or click Search in the top bar) to jump straight to any permitted patient by name, UHID, or mobile. Click **Demo guide** in the top bar for a concise screen-by-screen walkthrough.
4. **11 Built-in Demo Scenarios (`/demo-scenarios`)**: Click **"Load this scenario"** on any card to automatically switch to the recommended demo role, pre-fill relevant inputs, and open the target screen:
   1. **Duplicate Catch at Registration** — Near-duplicate phonetic/typo detection (`Ramesh Patel` vs `Ramesh Patil`, same DOB) without false positives for family members sharing a mobile number.
   2. **Emergency Unknown Patient + Identity Merge** — `Unknown Male #1` emergency registration ready for Admin-audited identity merge.
   3. **Morning Rush Queue + Waiting-Time Counter** — Live doctor queue with 12 waiting patients (10–35 min waits), one-click **Call Next**, **No-show**, and `/lobby` audio-chime display.
   4. **OPD Consultation with Allergy + Drug Interaction Warnings** — Penicillin-allergic patient on Warfarin triggering hard allergy & interaction warnings, plus **Sign and Print** in English/Hindi/Marathi.
   5. **Paediatric Visit with Growth Chart** — Child under 12 with 6 historical weight/height readings plotted on the WHO growth curve.
   6. **Indian GST Split Billing Showcase** — Mixed bill (OPD consult 0% + Deluxe Room ₹8,000/day 5% in `INV-RM` + Canteen 5% in `INV-CN` + Aesthetic 18% vs Therapeutic 0%).
   7. **Supervisor OTP Discount (>10%)** — Billing clerk requests a 15% discount; Admin reads the random 6-digit OTP on `/demo-phone`.
   8. **Credit Note with Proportional GST Reversal** — Mixed-rate invoice credit note splitting CGST/SGST per rate and enforcing the cumulative creditable cap.
   9. **Pharmacy FEFO + Schedule H1 + Schedule X** — Live FEFO batch preview, verified linked-Rx Schedule H1 dispensing (auto-filled read-only prescriber details), and Schedule X counter block.
   10. **Break-Glass Emergency Access + 30-Min Expiry + Admin Review** — Nurse requests Break-Glass for an unassigned patient; countdown banner runs for 30 minutes and queues for Admin review.
   11. **Offline Queue + Encrypted Outbox + Reconnect Sync** — Queues registrations/bills in an AES-GCM encrypted IndexedDB outbox with idempotent UUID `operationId` replay on reconnect.

---

## Demo Accounts

| Role | Username | Permitted Scope |
| :--- | :--- | :--- |
| **Admin** | `admin` | Users, tariffs, GST tax rules, reports dashboard, patient merge, Emergency access reviews, Demo data reset, Supervisor Phone (`/demo-phone`), and Audit Log + CSV export |
| **Front Desk** | `frontdesk` | 3-step patient registration, UHID generation, duplicate checks, appointments, and walk-in tokens (no diagnoses or prescriptions) |
| **Doctor** | `doctor` | Assigned patients, 3-column OPD workbench, 5 specialty templates, versioned clinical notes, and plain-language prescriptions (no billing or tariff edits) |
| **Nurse** | `nurse` | Vitals capture with automatic abnormal flags for assigned patients only (supports Break-Glass override) |
| **Pharmacist** | `pharmacist` | Live FEFO dispensing, expiry alerts, verified Schedule H/H1 prescription linking, Schedule X counter block, and printable H1 register (no clinical note edits) |
| **Billing** | `billing` | 4-step GST billing counter, Supervisor OTP overrides, Cash/UPI receipts, shift cash closing, and proportional-GST Credit/Debit notes (saved invoices are immutable) |

---

## Security & Clinical Integrity Model

- **Server-Owned Clock**: All invoice dates, FEFO expiry checks, token dates, Break-Glass expiry, and audit timestamps use an internal server clock (`now()`), ignoring client-supplied date fields in production paths.
- **Atomic Transactions**: Invoice creation and pharmacy dispensing run inside a snapshot-and-rollback transaction helper so stock deductions, prescription dispensed counts, invoices, H1 register rows, and audit entries commit all-or-nothing.
- **Proportional GST Credit/Debit Notes**: `CRN`/`DBN` notes reverse or add CGST/SGST proportionally per original invoice line rate (supporting both tax-inclusive and taxable-value entry) and block cumulative credits above the invoice grand total.
- **Verified Schedule H / H1 Dispensing**: Requires a signed prescription belonging to the same patient containing the dispensed drug, tracks per-line dispensed quantities to block over-dispensing, and auto-fills read-only prescriber details onto the H1 register.
- **Hardened Supervisor OTP**: Generates a cryptographically random 6-digit code (`crypto.getRandomValues`), stores only a salted SHA-256 hash, expires after 5 minutes, locks after 3 failed attempts, and delivers the code exclusively to the Admin-only in-memory `/demo-phone` inbox (never in API responses, audit logs, URLs, or browser storage).
- **30-Minute Break-Glass & Governance**: Emergency overrides auto-expire after 30 minutes with a visible countdown banner and appear in Admin's **Emergency access reviews** tab for audited sign-off.
- **Encrypted Offline Outbox**: Pending offline mutations are encrypted in IndexedDB using Web Crypto AES-GCM (256-bit) with a non-extractable (`extractable: false`) in-memory session key. Signing out warns on unsynced changes, clears IndexedDB, and rotates the key.
- **PII-Safe Audit Log & Idle Timeout**: Search audit entries store only search type (`NAME`/`MOBILE`/`UHID`) and a short SHA-256 hash—never raw queries. Mobile numbers in free-text reasons are masked (`XXXXXX3210`). Every entry records `sessionId`, `deviceInfo`, and `ipAddress`. Filtered CSV exports log an `EXPORT` audit event. An idle timer warns after 14 minutes and signs out automatically at 15 minutes.

---

## Known Demo Limitations

- **In-Memory Store**: All data lives in browser memory (except encrypted pending offline mutations in IndexedDB) and resets on full page refresh or via **Reports & Admin → Demo data → Reset demo data**.
- **Passwordless Role Switcher**: Designed for fast single-browser evaluation; there is no real password authentication or server session cookie yet.
- **Simulated Supervisor SMS (`/demo-phone`)**: In-memory Admin-only channel replacing an external SMS/TOTP gateway.
- **Synthetic Seed Data Only**: 220 synthetic patients, 12 doctors (`MMC-DEMO-0001..0012`), 8 staff, 90 tariffs, 160 fictional-brand drugs, and 45 days of generated activity using fake mobiles (`900000xxxx`) and fake ABHA numbers (`91-0000-0001-xxxx`).

---

## Scripts

```bash
npm run dev     # Start dev server on port 3000
npm test        # Run Vitest unit tests (GST, Rx link, transactions, clock, OTP, Break-Glass, outbox, audit, seed)
npm run lint    # TypeScript type-check (tsc --noEmit)
npm run build   # Production build with code-split chunks
```

---

## Migrating `src/services/api.ts` to a Real Backend (Node / Express / MongoDB)

Every UI component talks exclusively through async functions exported by `src/services/api.ts`. To swap in a production REST backend without changing UI screens:

1. **Preserve `api.ts` Signatures**: Replace `HmisService` method bodies with `fetch('/api/...')` calls carrying `HttpOnly; Secure; SameSite=Strict` session cookies (or short-lived JWTs) and forwarding `Idempotency-Key: <operationId>` headers for offline-synced mutations.
2. **Enforce RBAC & Patient Scope Server-Side**: Replicate role checks, assigned-patient checks, and 30-minute Break-Glass TTL queries in Express middleware backed by MongoDB collections (`users`, `patients`, `breakGlassGrants`). Never trust client-sent role or date fields.
3. **Immutable Ledgers & Gap-Free Sequences**: Store `invoices`, `clinicalNotes` versions, `h1Register`, and `auditLogs` as append-only collections with no `PUT`/`DELETE` endpoints, and allocate `INV-HC`, `INV-RM`, `INV-PH`, `INV-CN`, `CRN`, `DBN`, and UHID numbers inside multi-document MongoDB transactions.
4. **Atomic Stock & Slot Concurrency**: Run `dispensePharmacyOrder` and `bookAppointment` inside MongoDB replica-set transactions with unique compound indexes (e.g. `{ doctorId: 1, date: 1, slotTime: 1 }`) so concurrent requests cannot double-book or oversell batches.
5. **Real Out-of-Band Supervisor OTP**: Replace `demoPhoneChannel.ts` with an SMS/TOTP provider storing salted SHA-256 OTP hashes with a 5-minute TTL index in MongoDB or Redis and strict 3-attempt lockout.
6. **Encryption at Rest & WORM Audit Retention**: Enable MongoDB Client-Side Field Level Encryption (CSFLE) or KMS envelope encryption for PII (mobile, ABHA, address), capture real client IP from reverse-proxy headers (`X-Forwarded-For`), and stream `auditLogs` to tamper-evident WORM storage.
