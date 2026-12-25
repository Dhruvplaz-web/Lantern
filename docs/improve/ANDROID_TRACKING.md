# Android Background Tracking & SMS Policy (`G3`)

## Current State (Verified)
- **Web app:** Upfront honest notices warn that browsers pause GPS tracking when the phone locks or the user switches apps, and that WhatsApp/SMS alerts require the user to tap Send manually.
- **SMS (`SEND_SMS`):** Intentionally **absent** from `android/app/src/main/AndroidManifest.xml`. Emergency actions use user-initiated `tel:112` and `sms:` intents only — zero silent SMS, zero Google Play restricted-permission risk.
- **Android Foreground Service:** `android/app/src/main/java/in/lantern/app/BackgroundWatchdogService.java` is a **scaffold** (not yet wired to `MainActivity.java` or a Capacitor plugin for background GPS streaming). In `G3`, we updated it to:
  - Pass `ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION` on Android Q+ (API 29+/34+ requirement).
  - Handle `ACTION_STOP` and include a visible **Stop** action on the ongoing notification.
  - Use `START_NOT_STICKY` so the OS does not silently restart tracking after the user closes/stops it.
  - Use honest copy (`"Lantern active trip"` / `"Started by you. Tap Stop to end."`) — removed misleading `"SOS Guard Active"` copy.

## What Is Still Needed Before Claiming Background Tracking on Android
1. **Runtime permission sequence:** Request `ACCESS_FINE_LOCATION` while in foreground first, explain why clearly, and only then prompt for `ACCESS_BACKGROUND_LOCATION` (or run strictly as a user-initiated foreground service started from a visible button).
2. **Native location streaming plugin / bridge:** Either wire a Capacitor plugin (e.g., MIT-licensed `@capawesome-team/capacitor-background-geolocation` or `@capgo/capacitor-background-geolocation`, pinned after checking latest licence & advisories) OR add `FusedLocationProviderClient` inside `BackgroundWatchdogService.java` posting to `/api/live-share/{id}/update` using the existing owner token.
3. **Google Play Console declarations:**
   - Core-feature justification for `FOREGROUND_SERVICE_LOCATION` (+ `ACCESS_BACKGROUND_LOCATION` if requested).
   - Short screen-recording demo video showing user-initiated start, persistent notification, Stop action, and in-app disclosure.
   - Updated Data Safety form aligning with India DPDP Act 2023.
4. **Battery optimization testing:** Test on real Android OEM phones (Xiaomi/MIUI, OnePlus/OxygenOS, Samsung OneUI, Vivo/Realme) which aggressively kill background services at night.

## Why Silent `SEND_SMS` Is NOT Added
Google Play restricts `SEND_SMS` to default SMS handlers or pre-approved emergency physical-safety exceptions requiring formal Permissions Declaration review. Keeping `sms:` and `tel:112` intents guarantees reliable, transparent user control with zero store-rejection risk.
