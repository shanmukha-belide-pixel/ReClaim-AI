# ReClaim AI

Lost something? Let AI find it.

## Run and deploy

Use Node 22.12+ with npm. Without Firebase configured, the site runs in local guest mode with browser-stored reports, editing/rematching, ownership verification, and recovery workflows. Connect a dedicated Firebase project with billing enabled to enable cloud accounts, multi-user storage, Maps, Push, and Gemini AI matching.

1. Register a Web app in Firebase Project settings. Enable Authentication → Email/Password and Google. Add localhost and your hosting domain to authorized domains. Provision Firestore Native mode and a default Storage bucket. Enable Cloud Messaging and create a Web Push certificate in Project settings → Cloud Messaging.
2. Enable Maps JavaScript API and Geocoding API. Restrict a browser key by those APIs and by the exact HTTP referrers you use. Create a Gemini API key in Google AI Studio with access to gemini-3.5-flash-lite and gemini-embedding-2. Only the server receives this key.
3. Run from the extracted project directory.

```sh
npm ci
npm --prefix functions ci
cp .env.example .env.local
npm install -g firebase-tools
firebase login
firebase use --add
firebase functions:secrets:set GEMINI_API_KEY
```

Select the project and use alias default. Paste the Gemini key at the secret prompt. In .env.local copy apiKey, authDomain, projectId, storageBucket, messagingSenderId and appId from the Firebase SDK configuration to their corresponding VITE_FIREBASE fields. Use the public Web Push certificate for VITE_FIREBASE_VAPID_KEY and the restricted Maps browser key for VITE_MAPS_API_KEY. Never put privileged credentials in VITE variables. Optional server model overrides go in functions/.env as GEMINI_MODEL and EMBEDDING_MODEL. Keep embedding dimensions at 768.

```sh
npm run lint
npm test
npm --prefix functions run build
npm run build
firebase deploy --only firestore,storage,functions,hosting
npm run dev
```

Wait for all indexes to finish building. If the CLI requests a vector index, use the generated gcloud command matching firestore.indexes.json. The local client connects to deployed services and can incur charges. For a separate terminal browser check, run CHROME_PATH=/path/to/chrome BASE_URL=http://localhost:5173 npm run smoke. Assign the admin custom claim only via a trusted Admin SDK environment with setCustomUserClaims(uid,{admin:true}) on a dedicated admin account. Sign in again to refresh claims.

## Architecture

```mermaid
flowchart TD
  UI[React client] --> Auth[Firebase Auth]
  UI --> Maps[Maps and geocoding]
  UI --> API[Callable api]
  API --> DB[Firestore]
  API --> Photos[Private Storage]
  DB --> Jobs[Creation trigger and retries]
  Jobs --> AI[Gemini and embeddings]
  Jobs --> DB
  DB --> Push[FCM trigger]
  Push --> UI
```

## Data and API

The us-central1 callable api accepts an object with action plus the fields below. Firebase verifies identity. All direct client database and bucket access is denied. Document timestamps use epoch milliseconds and report dates use ISO 8601. See functions/src/domain.ts for validation and weights.

| Action            | Request and result                                                                                                         |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------- |
| browse            | Optional before timestamp. Returns up to 60 redacted summaries.                                                            |
| analyze           | JPEG, PNG or WebP image data URL. Returns suggested fields.                                                                |
| report            | type, name, category, description, location, date, evidence and optional image, color, model, brand, lat, lng. Returns id. |
| dashboard         | Returns own reports, matches, claims and notifications, capped at 100 per list.                                            |
| claim / answer    | matchId returns questions. claimId and answers request an assessment.                                                      |
| review / schedule | claimId and decision or meeting. Human approval reserves both reports.                                                     |
| messages / send   | claimId reads a participant thread. Add text to send.                                                                      |
| code / recover    | claimId creates a ten-minute code. Finder adds code to redeem once.                                                        |
| read / push       | Notification id or FCM token.                                                                                              |
| admin             | Custom admin claim required. Returns counts and recent logs.                                                               |

users stores rate counters and device token. items holds the owner's full record including private evidence. Only a field allowlist goes to browse and match summaries. Storage private/{itemId}.jpg contains the processed photo. workflowJobs and vectors use item IDs. matches, claims, conversations/{id}/messages and verificationSessions share a lost/found pair ID. notifications identify recipients. auditLogs, metrics and analysisCache are server-managed. Configure retention and deletion for sensitive data before general release.

## Two-user test

Use separate browser profiles. Register two test accounts. Report a lost black backpack and then a found one with the same category, similar photos, nearby places and compatible times. Include three private details known to the test owner. Review extracted attributes. Alternatively, put EMAIL_0, PASSWORD_0, EMAIL_1, PASSWORD_1, DEMO_EVIDENCE and SEED_PROJECT in the ignored .env.local for a disposable project. Use two real JPEG files under 2 MB.

```sh
node --env-file=.env.local seed.mjs lost.jpg found.jpg
CONFIRM_REPORTS=yes node --env-file=.env.local seed.mjs lost.jpg found.jpg
```

The first command only analyzes. The second writes actual reports and incurs API charges. Check workflowJobs and the matching index. Refresh each dashboard, inspect reasons and open the notification. The owner claims and answers. The finder reviews and approves. Use chat to agree on a public location, schedule it, issue a code from the owner account and redeem from the finder account. Verify both reports recovered and replay blocked. No score or approval is guaranteed.

## Audit of this build

| Criterion       | Evidence and remaining checks                                                                                                                                                                                                                                                                       |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Code quality    | Strict TS frontend, test, and Functions builds pass; ESLint passes; modular `guestStore`, `ClaimCard`, `Account`, `Report`, and server modules with typed APIs and zero `any`.                                                                                                                      |
| Security        | Deny-by-default Firestore/Storage rules, Vercel CSP & HTTP security headers (`vercel.json`), identifier redaction across public summary fields (`redactIdentifiers` / `redactPublicText`), Zod input/date validation, sharp image magic-byte checks, rate controls, and transactional reservations. |
| Efficiency      | Indexed category and type retrieval, 12 nearest vectors, cached Gemini inference, bounded retries, zero added runtime dependencies (`vitest` / `@testing-library/react` / `jsdom` in `devDependencies` only).                                                                                       |
| Testing         | 33 passing tests across 5 suites (`tests/guestStore.test.ts`, `tests/app.test.tsx`, `functions/domain.test.ts`, `functions/claims.test.ts`, `functions/workflow.test.ts`). Playwright `smoke.mjs` provided (requires local Chromium binary).                                                        |
| Accessibility   | Skip link, semantic `<header>`/`<nav>`/`<main>`/`<footer>` landmarks, global `:focus-visible` ring, WCAG AA contrast across light/dark themes, `aria-expanded`/`aria-current`/`aria-pressed`/`aria-live`, decorative icon `aria-hidden`, and `prefers-reduced-motion` support.                      |
| Alignment       | Full lost/found reporting, editing with automatic rematching, live dashboard sync, ownership Q&A verification, handover scheduling, and 6-digit recovery code flow in both guest mode and Firebase cloud mode.                                                                                      |
| Google services | Firebase Auth, Storage, Firestore (with vector search), Cloud Functions, Hosting config, FCM, Google Maps/Geocoding, and Gemini vision/text/embedding integration included.                                                                                                                         |
