# Phase 3 — Critical Adversarial Review (`improve/v2`)

Acting as an independent outside reviewer attacking every assumption, proxy signal, licence, privacy detail, security control, Android policy risk, cost, failure mode, and night-safety hazard in `docs/improve/PLAN.md`.

---

## Findings & Resolutions

### CR-1 (CRITICAL) — Proxy lighting in `src/engine/cityGraph/scoring.ts`
- **Attack:** Even though `public/graphs/` is currently empty, `scoring.ts` converts VIIRS ~500 m satellite radiance (`edgeNight`), GHSL built-up (`edgeBuilt`), road class (`LIGHT_PRIOR`), and unverified pole counts (`lampsPer100m >= 1.5` → `lightingMapped = 1`, `L = 0.95`) into edge safety scores. If anyone later drops a `.graph` file into `public/graphs/`, the app would immediately violate its own Safety Data Rules and mislead night walkers.
- **Resolution:** Fixed **before** any graph can be loaded (Plan `G5`), with regression tests proving none of those four proxy inputs ever set `lightingMapped = 1` or invent a `lighting` value. **Closed in plan (must pass in Phase 4).**

### CR-2 (CRITICAL) — `"More help nearby"` mistaken for `"Safest"`
- **Attack:** A stressed user walking alone at 11 PM might tap a green badge labelled `"More help nearby"` and assume the street itself is well-lit and safe.
- **Resolution:**
  - Never use green "safe" styling on `"More help nearby"` — use neutral/amber informational styling.
  - Explicitly display `"Not a safety rating"` right next to the label.
  - Show data source (`OpenStreetMap`) and snapshot date.
  - Never hide time/distance trade-offs (if a route with more POIs is 2× longer, warn plainly).
  - If POI/help data is also missing, do NOT show `"More help nearby"` at all.
- **Closed in plan.**

### CR-3 (HIGH) — False-blocking pedestrian routes on vehicle-only `access=private` or gates
- **Attack:** Indian OSM mappers often tag residential lane entrances as `barrier=gate` even when pedestrians walk freely through a side wicket gate. Blanket rejection would send users on huge detours down arterial highways.
- **Resolution:** Reject ONLY when walking is explicitly prohibited (`foot=no`, `foot=private`, `access=no` without `foot=yes|permissive`). For `access=private` (ambiguous) or unannotated `barrier=gate`, keep the route visible with a prominent `"Possible locked gate or private access"` warning so the user decides with full awareness. **Closed in plan.**

### CR-4 (HIGH) — SQLite backups retaining expired live locations (India DPDP Act 2023)
- **Attack:** Automated backups of `lantern_local.db` would preserve `live_shares.last_lat`, `last_lon`, and `trail` long after a share expires or the user taps `"I've arrived safely"`, violating DPDP data-minimization and the privacy policy.
- **Resolution:** `scripts/backup_sqlite.py` runs an online backup to a temp copy and **explicitly scrubs** (`DELETE` expired/stopped shares & null coordinates on backup copy) before rotating/saving, and the restore test verifies zero expired coordinates exist in the backup. **Closed in plan.**

### CR-5 (HIGH) — Sybil 3-account report quorum
- **Attack:** Because free Firebase email/password accounts can be created without phone/ID verification, one attacker can create 3 accounts and meet the 3-account quorum.
- **Resolution:** Honest documentation — do NOT claim Sybil-proofness. Verify that **unapproved reports do NOT alter routes** unless approved by a Civic/platform admin (or explicitly document the exact server gate in `api/civic.py` / `api/main.py` during Phase 5). **Closed in plan (verify code in Phase 5).**

### CR-6 (HIGH) — Android `SEND_SMS` and Foreground Service Play Policy rejection
- **Attack:** Adding `SEND_SMS` or background location without Play Console declarations causes immediate store rejection and false expectations of silent emergency SMS.
- **Resolution:** Zero silent SMS (`sms:`/`tel:112` intents only). Document exact Play Console FGS requirements and keep web lock-screen limits prominently visible. **Closed in plan.**

### CR-7 (MEDIUM) — Structured logs accidentally leaking PII or coordinates
- **Attack:** Logging raw URL query strings (`/api/safe-havens?lat=18.5&lon=73.8`) or request bodies writes user locations to server logs.
- **Resolution:** Request logging middleware logs **only** `request_id`, `method`, `route_template` (path without query string!), `status_code`, `duration_ms`, and error class. Never log query strings, headers (`Authorization`, `x-view-key`), request bodies, IPs, coordinates, names, or phone numbers. **Closed in plan.**

### CR-8 (MEDIUM) — Rate limiting blocking emergencies
- **Attack:** Aggressive global rate limits could block an SOS call or arrival check-in during a real emergency.
- **Resolution:** `tel:112` and `sms:` execute entirely client-side (never hit backend). Verify alert/SOS live-share endpoints allow safe burst margins while protecting against abuse. **Closed in plan.**

### CR-9 (MEDIUM) — `Idempotency-Key` poisoning / memory growth
- **Attack:** Unbounded idempotency tables grow forever or collide across users.
- **Resolution:** Scope keys by `(endpoint, key_hash)` with a short TTL (e.g., 24h) and prune expired rows in SQLite. **Closed in plan.**

### CR-10 (LOW) — `ConsentBanner` hiding SOS or `Start Navigation` on small viewports
- **Attack:** Reflowing a banner carelessly on `360px` phones could push the SOS button offscreen or cause layout shift (CLS).
- **Resolution:** Keep banner compact, dismissible, fixed/docked clear of header tabs, SOS, and route cards; verify at `360`, `375`, `768`, and `1440` widths. **Closed in plan.**

---

## Status Summary
- **Open CRITICAL findings:** `0`
- **Open HIGH findings:** `0` (all mitigated in plan; require code/test proof in Phases 4–6)

## Items Requiring Human Outside Review
1. **Legal / DPDP Act 2023 compliance:** Privacy policy wording, breach response workflow, Grievance Officer contact, and backup retention period.
2. **Translations (Hindi & Marathi):** All safety warnings, `"Not a safety rating"`, `"More help nearby"`, gate warnings, and SOS instructions need native-speaker safety review.
3. **Google Play Console declarations:** Foreground service justification, `ACCESS_BACKGROUND_LOCATION` demo video, and Data Safety form (when building Android release).
4. **Night field testing on real phones:** Real GPS lock-screen behavior, glare/contrast, battery drain, and whether actual Pune streets match OSM gate/access warnings.
5. **Security penetration test:** Firebase Auth rules, allowed domains, CORS origin allowlist on the deployed host, and Civic/Admin RBAC tokens.
