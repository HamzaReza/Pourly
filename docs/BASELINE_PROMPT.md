# Baseline prompt: lessons from building Pourly

Paste this into a new project **together with** your app spec. It lists everything that had to be fixed or changed in Pourly after the original spec was built, so the new app gets it right the first time. Where this file and the new spec disagree on a technical point, follow this file unless the spec explicitly says otherwise.

Stack this applies to: Expo SDK 58 (React Native 0.88, New Architecture, Hermes), Android-only, EAS, yarn, Firebase (JS SDK, Hosting, Functions, Firestore), RevenueCat, AdMob with UMP consent, Skia + Reanimated.

---

## 1. Working agreement

- Use yarn 1.22.x only, and `npx expo install` for Expo packages. Never use pnpm or npm installs.
- Build in phases and stop after each one with a summary, the proposed tests and the commits. The owner reviews before the next phase starts.
- Write tests after the implementation (no TDD unless the owner says "yes"). Run them at checkpoints, not only at the end.
- Keep a decision log, `docs/DECISIONS.md`. Every deviation from the spec and every post-launch change gets a numbered row: topic, decision, source. Where they disagree, the log wins over the spec.
- Never commit or push without being asked, and never add AI attribution to commits or PRs.
- Before every Android `adb` input or screenshot, check that the foreground window is exactly `<package>/<package>.MainActivity`. A full-screen ad (`com.google.android.gms.ads.AdActivity`) runs under the same package, so a check on the package alone is not enough. If a wait times out, stop; never tap after a timeout. Never tap inside real ads, never make real purchases, never sign out or delete accounts.

---

## 2. Build and release setup

### EAS
- Running `eas init` with a dynamic `app.config.ts` can't write the config. Add `owner` and `extra.eas.projectId` to `app.config.ts` by hand.
- Only build the `armeabi-v7a` and `arm64-v8a` ABIs. Set `ORG_GRADLE_PROJECT_reactNativeArchitectures=armeabi-v7a,arm64-v8a` in the `env` of `eas.json` (preview and production). x86 is emulator-only and doubles build memory.
- **EAS cloud builds ran out of memory** ("Gradle daemon disappeared") with Skia, Reanimated and the native ad and billing SDKs. Build locally with `eas build --local` instead. A local build peaks at about 3.6 GB.
- **Local build working folder:** the default `/var/folders/.../T` gets cleaned by macOS during a build, which deleted files mid-build. Always set `EAS_LOCAL_BUILD_WORKINGDIR=$HOME/.eas-build-local` and empty it before each build, because the local build plugin refuses a non-empty folder.
- One-word `package.json` scripts:
  ```json
  "build":   "rm -rf $HOME/.eas-build-local && EAS_LOCAL_BUILD_WORKINGDIR=$HOME/.eas-build-local eas build -p android --profile production --local --output dist/app.aab",
  "preview": "rm -rf $HOME/.eas-build-local && EAS_LOCAL_BUILD_WORKINGDIR=$HOME/.eas-build-local eas build -p android --profile preview --local --output dist/app-preview.apk",
  "submit":  "eas submit -p android --profile production --path dist/app.aab",
  "release": "yarn build && yarn submit"
  ```
- Set `"appVersionSource": "remote"` and `"autoIncrement": true` on the production profile, so every upload gets a new versionCode.
- Never paste build logs publicly: they can contain the base64 keystore and its passwords.

### R8 / ProGuard (release-only crashes)
- With `enableMinifyInReleaseBuilds: true`, **R8 removed WorkManager's Room-generated `WorkDatabase_Impl`**, which Room loads by reflection. The release app crashed on launch with "Failed to create an instance of androidx.work.impl.WorkDatabase". Debug builds never showed it. Add these from day one with `expo-build-properties`:
  ```js
  extraProguardRules: [
    '-keep class * extends androidx.room.RoomDatabase { <init>(); }',
    '-keep class androidx.work.impl.WorkDatabase_Impl { *; }',
    '-keep class androidx.work.impl.** { *; }',
  ].join('\n'),
  ```
- **Test on a release-type build (`yarn preview`) before every upload.** Debug builds don't shrink code, so a whole class of crashes never appears in them.

### Debug vs preview builds
- Use `yarn android` (`expo run:android`) for fast UI iteration. If port 8081 is already taken by another project, use another one (`--port 8082`) with `adb reverse tcp:8082 tcp:8082`.
- Use `yarn preview` to check release behaviour: R8, real ad SDK, performance and audio.
- Debug and preview are signed with different keys, so switching between them on a phone means uninstalling first, which wipes local data.
- Xiaomi/MIUI asks for an on-screen confirmation for every USB install (`INSTALL_FAILED_USER_RESTRICTED` if nobody taps it). Turn on "Install via USB" and "USB debugging (Security settings)".

### Store assets
- The Play feature graphic must be **opaque 24-bit RGB** (no alpha channel), or Play Console rejects it.
- Play has no plain `es` locale. Ship separate `es-419` and `es-ES` listings.
- Make all screenshots from one device size, with no status bar, and centre any dialogs.

---

## 3. Firebase

- **Use the Firebase JS SDK** (`firebase`) with `initializeAuth` + `getReactNativePersistence(AsyncStorage)`. There's no `google-services.json`; config comes from `EXPO_PUBLIC_FIREBASE_*` env vars. Firestore has no offline persistence on React Native, so the persisted Zustand store is the offline cache.
- **Google sign-in** (`@react-native-google-signin/google-signin`, then `signInWithCredential`) requires:
  - **SHA-1 fingerprints** registered on the Firebase Android app for the debug keystore, the EAS upload key **and the Play App Signing key**. Without the Play key, copies installed from Play fail with `DEVELOPER_ERROR` (code 10).
  - `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` = the **Web** client of the same project.
  - OAuth consent screen with a **support email**, and either "In production" or the testers added as test users.
  - Authorized domains: `<project>.firebaseapp.com` and `<project>.web.app`.
- **Cloud Functions v2 (Node 22):**
  - On the very first deploy, "Failed to list functions" means the APIs were only just enabled. Retry.
  - Set an Artifact Registry cleanup policy (`firebase functions:artifacts:setpolicy`), or the deploy warns and old images cost money.
  - Keep secrets in Secret Manager (`defineSecret`), never in `functions/.env`.
  - Functions deploy only their own folder, so copy shared code (for example a product table) into `functions/src` with a predeploy script.
- **Webhook security:** the RevenueCat webhook must check its authorization secret and return 401 otherwise. Account deletion must be an authenticated callable that uses only `request.auth.uid`; never offer delete-by-email.
- "Unknown trigger" next to an HTTP function in the console is only a display quirk.
- **Firestore rules:** validate every field of the cloud save. To make documents identifiable in the console, store `email` in the user document, but **only accept the account's own verified email** (`data.email == request.auth.token.email`). Keep the UID as the document ID. Deploy rule changes **before** shipping a client that writes new fields.
- Run Firestore rules tests on the emulator. firebase-tools needs **JDK 21+** (`JAVA_HOME=…/jbr-21`).
- Hosting `public/`: privacy policy, terms, account deletion page, 404, and `app-ads.txt`. Add `.firebase/` to `.gitignore`.

---

## 4. Purchases (RevenueCat + Google Play)

- In Play's one-time product model, each product needs a **purchase option ID**. Use `buy`.
- Consumable vs non-consumable is set **in RevenueCat**, not in Play. RevenueCat's `baseProductId` drops everything after `:`.
- The RevenueCat ↔ Play service account needs **Pub/Sub Admin** (Pub/Sub Editor isn't enough) for real-time notifications.
- **Fulfilment:**
  - **Signed-in players** are fulfilled **only by the server**: the webhook writes `users/{uid}/grants/{transactionId}` and the app listens and applies.
  - **Guests** are fulfilled on the device.
  - Both paths are deduplicated by the store transaction ID.
  - A `TRANSFER` event never re-grants.
  - Refunds write a negative grant, and balances never go below 0.
- At sign-in, call `Purchases.logIn(uid)` so guest purchases move to the account.
- **What to explain to the owner:** guests keep Remove Ads/VIP through "Restore purchases", but consumables (coins) bought as a guest are lost if the app is deleted before signing in. So show the sign-in prompt prominently.
- **Cloud merge:**
  - Highest level, best stars per level, and unions of themes, chapters and transactions.
  - Balances: server value + local change since the last sync. Use the higher value when there's no baseline for that account; never sum.
  - Never overwrite a save written by a newer schema version.

---

## 5. Ads (AdMob + UMP)

- **Load nothing ad-related before the first frame.** Run UMP consent, then initialise the SDK, only once the player reaches the **start of level 5**; the ad-free first levels are intentional. Release builds without consent get no ads at all.
- **Interstitials only on Next after a win, and only when:**
  - the level just won is 6 or later
  - at least 3 levels have been won since the last interstitial
  - at least 2 minutes have passed since the last interstitial
  - at least 1 minute has passed since a rewarded ad
  - it's past the first 5 minutes of the first session
  - the player doesn't own Remove Ads or VIP
  - it's not the daily challenge or a skipped level

  If no ad is loaded, skip it; never block the player.
- **Request configuration:** max content rating **PG**, `tagForChildDirectedTreatment: false`, `tagForUnderAgeOfConsent: false`.
- **AdMob console:**
  - Blocking: Dating, Politics, Sexual content, Religion, Sexual & reproductive health, Social casino, Drugs & supplements, Get-rich-quick.
  - GDPR message: Consent + Manage options + **Do not consent** turned on.
  - Ad partners: keep the commonly used partners list.
- `app-ads.txt` goes at the root of the Play listing's **Website** domain, which must match exactly.
- **Debug builds use mock ads; preview builds use Google's test IDs**, set with `EXPO_PUBLIC_ADS_USE_TEST_IDS=true` and the sample app ID in the preview env. Only production builds use the real units.
- **Rewarded ads must not make the game trivial.** Pourly first gave a free +Tube per level for an ad, which made levels too easy, and it was removed. Power-ups that change difficulty cost coins; ads are for coins, double coins, the daily gift ×2 and skipping a stuck level.
- **A full-screen ad is its own Android Activity:** while it's up, React Native reports `AppState` = `background`. Never release or recreate resources on `background` that the game needs right after the ad (see audio). Pause around ads explicitly (`pauseAll`/`resumeAll`) and don't resume on an `active` event while an ad is still showing.

---

## 6. Audio: use `react-native-audio-api` from the start

**Don't use `expo-audio` (or expo-av) for game sound effects.** On a Xiaomi test phone (Android 15):
- **Silent first play:** each player is an ExoPlayer. A player sitting rewound and paused reported "playing" and ran its clock to the end, but never started its AudioTrack, so the first sound of every player was silent.
- **Lag:** only a play from the ended state rebuilt the track, about 200 ms late.
- **Leak:** `remove()` doesn't free the native player (only the shared object's `release()` does). Every recreate leaked AudioTracks until Android refused new ones ("AudioFlinger could not create track").
- **Ads made it worse:** recreating players on every ad (because of the `background` event) silenced all sound after 2–3 ads.

**Do this instead:**
- `react-native-audio-api` with one `AudioContext({ androidOutputProfile: 'media' })` per session.
- Decode every WAV once (`ctx.decodeAudioData(require('…wav'))`).
- `play` = new `AudioBufferSourceNode` → `destination` → `start()`. Overlap is free; no pools.
- **Suspend** the context in the background and during ads, **resume** after; close it only on shutdown.
- Plugin options: `iosBackgroundMode: false`, `androidForegroundService: false`, `androidPermissions: []`. Don't call `observeAudioInterruptions`, so it mixes with other apps.
- **Its decoder rejects very short WAVs** (a 30 ms / 2.7 KB file failed). Pad every effect to at least 60 ms with trailing silence.

**Sound design:**
- **Level effects by loudness (RMS), not peak.** Peak normalisation left a buzz about 13 dB louder than a pour. Generate WAVs with an RMS target per effect (about −16 dBFS, with error/tap about −18 to −19) and a peak ceiling of 0.9.
- **Sync sounds to the animation, not the tap.** The pour sound starts when the stream starts (`POUR_STREAM_START_MS`, scaled by reduced motion), not when the tube starts moving. The haptic stays on the tap.
- **Phone modes:** effects play on silent/vibrate at media volume and follow only the in-game Sound toggle. Haptics follow only the in-game Vibration toggle: patch `expo-haptics` to use `USAGE_MEDIA` (API 33+) / `USAGE_GAME` (API 26–32) so the system touch-feedback switch doesn't mute them.
- **How to check sound on a device without listening:** on MIUI, logcat `AudioTrackImpl [audioTrackData]` prints a per-second count of non-silent ms for the app's stream; `dumpsys audio` shows the stream state. A human still has to listen for timing.

---

## 7. Rendering, input and performance

- Draw the whole board in **one full-screen Skia canvas** (React Native views for HUD and overlays), and keep animations on the UI thread with Reanimated.
- **Don't pass dependency arrays to Reanimated hooks** (`useDerivedValue`, `useAnimatedStyle`, …). They're ignored on native and warn on every launch.
- **Keep animated tubes inside the canvas bounds:** clamp pour positions so a tube lifted near an edge never leaves the canvas.
- **Hit areas** are each tube plus its lift headroom and shadow plus 12 dp of slop, not the full board height. Taps on empty space do nothing.
- **Make pour pacing comfortable.** Final numbers after three rounds of device tuning:

  | Constant | Value |
  |---|---|
  | `POUR_TRAVEL_MS` | 420 (`easeInOutSine`, not cubic) |
  | `POUR_STREAM_START_MS` | 470 |
  | `POUR_BASE_MS` | 550 |
  | `POUR_SEGMENT_MS` | 200 |
  | `POUR_RETURN_MS` | 420 |

  A 2-segment move takes about 1.37 s. Reduced motion multiplies everything by 0.4.
- Keep an adaptive quality monitor (frame times) that lowers effects on slow phones and remembers it, plus a manual quality setting.
- **Android Back:** every dialog and sheet registers its own Back handler while visible, so Back closes **only the topmost popup**, and Back in a game opens Pause.
- **Splash:** hide the native splash once the first screen has laid out, with a ~1.5 s safety timeout. Start ads, purchases, auth and notifications in an idle callback after the first frame. Don't add a loading screen for audio; it wasn't the cause of missing sounds.
- **UI rules:**
  - inputs show focus with the border only (no glow or second outline)
  - a dialog's submit button is a distinct verb, not a copy of its title
  - font fallback to the system font for ru/ar/hi/ja/ko
  - plural forms for every counted string in every locale, with a locale-parity test

---

## 8. Game design rules (water-sort; adapt for other genres)

- **Stars must mean something:**
  - `moves` counts every pour, **plus one per undo** (the undone pour stays counted) **and one per hint**; restart resets it.
  - 3★ ≤ `ceil(par × 1.3)`, 2★ ≤ `ceil(par × 1.8)`, else 1★, using integer math.
  - The original 1.4/2.0 with undo refunding the pour gave 3★ on almost every level.
- **Progression gates** (if any) must only sell what's playable right now. Pourly sold "unlock chapter 3" while the player was still in chapter 2, but levels are played in order, so the purchase opened nothing. Only offer a coin unlock once the player has actually reached the gate; before that, show "After level N, you can also unlock it with coins", and have the unlock function itself refuse the purchase too, not only hide the button.
- **Hints:** charge nothing when no move is found. If the solver *proves* the board is unsolvable (search exhausted, not capped), say "Can't be solved from here. Undo, add a tube or restart." instead of "No hint found".
- **Stuck detection** = no legal pour except pointless ones (a single-colour tube into an empty tube). Full unsolvability detection after every pour is too expensive on a phone.
- **+Tube:** at most 2 per level; owned stock, then VIP's free tube, then 40 coins, then the Shop. Restart keeps tubes already added. No ad option.
- **Shop power-up bundles, coins only** (3 hints 60, 3 tubes 100, 3 undos 25): spend and grant in one atomic store update; confirm first. Inside the Shop, the "Not enough coins" dialog shows Close only, with no "Shop" button.
- **Levels:** fixed for every player. Pre-generate 1–300 (validated by the solver, par = best found within a **node** budget, not a time budget, so par is identical on every device). Generate later levels deterministically from the level number. The daily challenge is seeded by date. Make every 10th level "hard".
- **VIP perks** that cost nothing to run: a daily coin/hint bonus, a free +Tube per level, and cheaper chapter unlocks. No streak freeze.

---

## 9. Testing checklist before every store upload

1. `yarn tsc --noEmit`, `yarn lint` (0 warnings) and `yarn jest --ci`, plus the functions tests and the Firestore rules tests (emulator, JDK 21).
2. `yarn preview`, install on a real (ideally Xiaomi/MIUI) phone, then:
   - cold launch and play the first 3 levels
   - check the first pours and first button sounds are audible
   - reach level 5+ and watch a rewarded ad and an interstitial; sound must work right after each one
   - Home key and back again
   - Shop flows, with no real purchases
   - Google sign-in, if it's a Play-installed copy
3. Check logcat for `FATAL`, `AndroidRuntime`, `ReactNativeJS` errors, `AudioFlinger could not create track`, `E_READ_ASSET` and decode errors.
4. Then `yarn release` and promote to the testing track in Play Console.
