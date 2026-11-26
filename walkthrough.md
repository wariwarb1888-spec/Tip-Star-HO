# TIPSTARS — Phase 9 Security Audit & Verification Walkthrough

## Security Summary

During Phase 9 private-launch readiness auditing across the backend Express server, SQLite double-entry financial ledger, Firebase Auth / Google Sign-In flow, React web frontend, and native Kotlin/Jetpack Compose Android client, several security and functional issues were identified and verified fixes were implemented:

1. **Google Sign-In MFA & Account Suspension Enforcement (`/api/auth/google`, `AuthContext`, `JoinAndLoginPages`)**:
   - Previously, `POST /api/auth/google` issued an active session token immediately upon validating a Firebase Google ID token, bypassing both two-factor authentication (`mfa_enabled = 1`) and `account_status === 'suspended'` checks, and did not auto-provision `creators` / `organisations` records on first creator/organisation registration.
   - Fixed the backend endpoint to reject suspended accounts (`403`), issue a short-lived single-use `mfa_challenge` token when MFA is active on the matched user before any session is created, and provision creator/organisation records atomically on Google onboarding. Updated the React auth context and Join/Login pages to complete the MFA verification step seamlessly.

2. **Organisation Balance Consistency Across Refunds & Disputes (`src/server/payments.ts`)**:
   - `postTipSettlementInTx` and `runLedgerReconciliation` attributed organisation-owned project tips to `organisation_balances` and `ORG_AVAILABLE:` / `ORG_PENDING:` / `ORG_RESERVED:` accounts, whereas `postTipRefund`, `openTipDispute`, and `resolveTipDispute` still referenced `creator_balances` and `CREATOR_*` accounts.
   - Updated refund reversals and dispute open/resolve transitions to resolve the recipient entity consistently via `resolveIntentLedgerTarget`, ensuring organisation tips refund and dispute accurately against `organisation_balances` and maintain balanced double-entry reconciliation.

3. **Rate-Limiter IP Spoof Resistance, Memory Pruning & HTTP Hardening (`src/server/security.ts`, `src/server/app.ts`)**:
   - Hardened `getClientIp` to read Express-resolved `req.ip || req.socket.remoteAddress` instead of blindly trusting raw `X-Forwarded-For` headers when not behind a configured proxy (`trustProxy` enabled only when explicitly set or running on Cloud Run).
   - Added expired bucket cleanup to `createRateLimiter` when bucket counts grow past 2,000 entries, added rate limiters to `POST /api/tts` and `POST /api/tips/intents`, disabled `X-Powered-By`, added standard defensive response headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`), sanitized formula characters in CSV statement exports, and added a JSON `404` handler for unknown `/api/*` routes.

4. **Native Android API & Currency Handling Fixes (`/android`)**:
   - Fixed `CreatorDto.portfolio` deserialization mismatch (`PortfolioItemDto` objects matching the backend schema instead of `List<String>`).
   - Fixed hardcoded `* 100` minor-unit conversion in `WithdrawalRequestsScreen` to use `minorUnitsPerMajor` from the active currency configuration.
   - Preserved reported creator usernames when navigating from a creator profile to `HelpSupportScreen`.

## PoC Verification

All fixes were verified using automated backend integration tests (`npm test` -> 19/19 tests passing across Phases 2–9), Firestore security rule linting (`npx eslint firestore.rules`), TypeScript typechecking (`npm run lint`), and Vite production build (`vite build`):

1. **Google Sign-In Suspension & MFA Challenge Verification (`tests/phase9-audit-readiness.test.ts` — Phase 9.1)**:
   - Verified via an injected mock token verifier (`createTipstarsApp({ verifyGoogleIdToken })`) that unverified Google emails return `403`, new creator Google sign-in provisions a public creator profile, enabling TOTP MFA forces `POST /api/auth/google` to return `{ mfaRequired: true, mfaChallengeToken }` without a session token until verified at `POST /api/auth/mfa/verify-login`, and suspending the account causes `POST /api/auth/google` to return `403`.

2. **Organisation Refund, Dispute & Double-Entry Ledger Reconciliation (`tests/phase9-audit-readiness.test.ts` — Phase 9.2)**:
   - Verified tipping a verified organisation project, processing a refund (`postTipRefund`), opening and winning a dispute (`openTipDispute` -> `resolveTipDispute('won')`), and opening and losing a dispute (`resolveTipDispute('lost')`) debit/reserve/restore `organisation_balances` cleanly while `creator_balances` remains untouched and `runLedgerReconciliation` passes with zero unbalanced transactions or negative balances.

3. **Rate-Limiter Spoof Resistance, Security Headers, Terminal `/api/*` 404 & CSV Export (`tests/phase9-audit-readiness.test.ts` — Phase 9.3)**:
   - Verified `X-Content-Type-Options: nosniff` and `Referrer-Policy` headers are present without `X-Powered-By` or iframe-blocking `X-Frame-Options`, unknown `/api/*` routes return JSON `404`, `POST /api/tts` enforces `429` + `Retry-After` even when rotating `X-Forwarded-For` when `trustProxy: false`, organisation CSV exports neutralize formula prefixes, and the immutable admin audit log hash chain passes integrity checks.

4. **Android Unit Test Update (`android/app/src/test/java/com/tipstars/app/TipstarsRepositoryAndViewModelTest.kt`)**:
   - Added `creatorDetailDeserializesStructuredPortfolioItems` covering JSON deserialization of structured `PortfolioItemDto` arrays. Note: Gradle/JDK/Android SDK binaries are not installed in this Linux container, so Android compilation and instrumentation tests were verified by static inspection and require execution in Android Studio / CI before Play Internal Testing distribution.
