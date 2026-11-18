# Secrets & Firebase Web API Key Restriction Guide

## 1. Backend-Only Secrets (Mappls, AI Providers)
- Store `MAPPLS_API_KEY` (and OAuth2 `MAPPLS_CLIENT_ID` / `MAPPLS_CLIENT_SECRET`) strictly in server-side `.env` (gitignored).
- Never prefix backend keys with `VITE_` — Vite inlines all `VITE_*` variables into `dist/` client bundles.
- `pnpm run build` runs `scripts/check_dist_secrets.mjs` to fail the build if any forbidden secret pattern appears in `dist/`.
- **Action Required:** Rotate any previously exposed Mappls Static Key in the Mappls Developer Console immediately.

## 1b. Mappls Quota, Cutoff & ToS Caching Policy
- Set `MAPPLS_DAILY_QUOTA` in server-side `.env` (default `1000` calls/day UTC).
- `api/mappls.py` enforces an **80% global safety cutoff** (e.g. `800` calls/day on a `1000` budget): once reached, `/api/mappls/*` refuses new upstream calls with `HTTP 429 (MAPPLS_DAILY_QUOTA_CUTOFF)` and clients automatically fall back to OSRM + the local SQLite spatial store without silent mislabeling.
- Per Mappls Terms of Service, raw API responses are **never persisted to disk or database**. Only short-lived, bounded RAM-only response caching (90s for routes/autosuggest, 120s for nearby, max 256 entries) and in-flight request deduplication are used.
- Whenever Mappls supplies a route or safe haven, the UI displays visible `Powered by Mappls (MapmyIndia)` attribution.

## 2. Firebase Web API Key Restrictions (Google Cloud Console)
Firebase Web `apiKey` values in `src/config/firebase.ts` are client identifiers, not private credentials, **provided they are locked down in Google Cloud Console**:
1. Open **Google Cloud Console -> APIs & Services -> Credentials** and select the Browser key matching `src/config/firebase.ts`.
2. Under **Application restrictions**, select **Websites** and allowlist ONLY your production domains (e.g., `https://surakshitpath.org/*`, `http://localhost:5173/*`).
3. Under **API restrictions**, select **Restrict key** and allow ONLY the required Firebase client APIs (Identity Toolkit API, Token Service API, Cloud Firestore API).
4. Enforce **Firebase App Check** (reCAPTCHA Enterprise / Play Integrity) and strict Firestore Security Rules so unauthorized clients cannot abuse quotas.
