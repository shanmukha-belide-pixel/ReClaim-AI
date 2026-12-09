# ReClaim AI
Lost something? Let AI find it.

## Run and deploy
Use Node 22.12+ with npm. Use a dedicated Firebase test project with billing enabled. The initial unconfigured build supports navigation and per-tab drafts. It does not create accounts or substitute generated data for cloud results.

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

| Action | Request and result |
|---|---|
| browse | Optional before timestamp. Returns up to 60 redacted summaries. |
| analyze | JPEG, PNG or WebP image data URL. Returns suggested fields. |
| report | type, name, category, description, location, date, evidence and optional image, color, model, brand, lat, lng. Returns id. |
| dashboard | Returns own reports, matches, claims and notifications, capped at 100 per list. |
| claim / answer | matchId returns questions. claimId and answers request an assessment. |
| review / schedule | claimId and decision or meeting. Human approval reserves both reports. |
| messages / send | claimId reads a participant thread. Add text to send. |
| code / recover | claimId creates a ten-minute code. Finder adds code to redeem once. |
| read / push | Notification id or FCM token. |
| admin | Custom admin claim required. Returns counts and recent logs. |

users stores rate counters and device token. items holds the owner's full record including private evidence. Only a field allowlist goes to browse and match summaries. Storage private/{itemId}.jpg contains the processed photo. workflowJobs and vectors use item IDs. matches, claims, conversations/{id}/messages and verificationSessions share a lost/found pair ID. notifications identify recipients. auditLogs, metrics and analysisCache are server-managed. Configure retention and deletion for sensitive data before general release.

## Two-user test
Use separate browser profiles. Register two test accounts. Report a lost black backpack and then a found one with the same category, similar photos, nearby places and compatible times. Include three private details known to the test owner. Review extracted attributes. Alternatively, put EMAIL_0, PASSWORD_0, EMAIL_1, PASSWORD_1, DEMO_EVIDENCE and SEED_PROJECT in the ignored .env.local for a disposable project. Use two real JPEG files under 2 MB.

```sh
node --env-file=.env.local seed.mjs lost.jpg found.jpg
CONFIRM_REPORTS=yes node --env-file=.env.local seed.mjs lost.jpg found.jpg
```

The first command only analyzes. The second writes actual reports and incurs API charges. Check workflowJobs and the matching index. Refresh each dashboard, inspect reasons and open the notification. The owner claims and answers. The finder reviews and approves. Use chat to agree on a public location, schedule it, issue a code from the owner account and redeem from the finder account. Verify both reports recovered and replay blocked. No score or approval is guaranteed.

## Audit of this build
| Criterion | Evidence and remaining checks |
|---|---|
| Code quality | Strict TS frontend and Functions builds passed. ESLint passed. React components and server domain, service, workflow and claim modules are separate. |
| Security | Deny-by-default rules, callable identity checks, image decoding, rate controls and transactional reservations. Test rules, races, AI leakage and abuse in staging. No automatic sanitization of every free-text identifier. |
| Efficiency | Indexed category and type retrieval, 12 nearest vectors, cached inference, bounded retries. Geography affects ranking after retrieval. No load tests. |
| Testing | 15 Vitest checks passed in functions/domain.test.ts. Playwright smoke script provided, preview relay unavailable. No live integration or emulator run. |
| Accessibility | Labels, status messages, keyboard controls and manual location entry. Screen reader, contrast, mobile and WCAG conformance unverified. |
| Alignment | New reports trigger matching and the claim workflow. No report editing or rematching on edits. Admin metrics count all matches and flagged claims. Dashboard refresh required. Two-account recovery unverified. |
| Google services | Firebase Auth, Storage, Firestore, Functions, Hosting config, FCM, Maps and Gemini source included. Credentials and project required. No Firebase deployment or live Google smoke test performed. |
