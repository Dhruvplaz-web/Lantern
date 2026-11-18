# Secrets & Firebase Web API Key Restriction Guide

## 1. Backend-Only Secrets (Mappls, AI Providers)
- Store `MAPPLS_API_KEY` (and OAuth2 `MAPPLS_CLIENT_ID` / `MAPPLS_CLIENT_SECRET`) strictly in server-side `.env` (gitignored).
- Never prefix backend keys with `VITE_` — Vite inlines all `VITE_*` variables into `dist/` client bundles.
- `pnpm run build` runs `scripts/check_dist_secrets.mjs` to fail the build if any forbidden secret pattern appears in `dist/`.
- **Action Required:** Rotate the previously exposed Mappls Static Key (`dxzt...`) in the Mappls Developer Console immediately.

## 2. Firebase Web API Key Restrictions (Google Cloud Console)
Firebase Web `apiKey` values in `src/config/firebase.ts` are client identifiers, not private credentials, **provided they are locked down in Google Cloud Console**:
1. Open **Google Cloud Console -> APIs & Services -> Credentials** and select the Browser key matching `src/config/firebase.ts`.
2. Under **Application restrictions**, select **Websites** and allowlist ONLY your production domains (e.g., `https://surakshitpath.org/*`, `http://localhost:5173/*`).
3. Under **API restrictions**, select **Restrict key** and allow ONLY the required Firebase client APIs (Identity Toolkit API, Token Service API, Cloud Firestore API).
4. Enforce **Firebase App Check** (reCAPTCHA Enterprise / Play Integrity) and strict Firestore Security Rules so unauthorized clients cannot abuse quotas.
