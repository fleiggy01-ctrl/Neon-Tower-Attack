# Publishing to Google Play

Neon Tower Attack ships to Play as a Trusted Web Activity (TWA): a small Android app that opens the game from GitHub Pages full screen, with no browser bar. The game itself has no server, plays offline through `sw.js`, and needs no Android permissions.

Requirements below were checked against Google's documentation in December 2026. Recheck the target API level before each upload, because Google raises it every year.

## Checklist

| Requirement | Status |
|---|---|
| Upload an Android App Bundle (`.aab`) | Built by PWABuilder or Bubblewrap (below) |
| Target API level 36 (Android 16) for new apps and updates from 31 August 2026 | Bubblewrap 1.28 and PWABuilder generate `targetSdkVersion 36`, `minSdkVersion 24` |
| 64-bit support | No native code, nothing to do |
| App signed, Play App Signing enabled | You create an upload key; Google holds the app signing key |
| Digital Asset Links, so the app opens without a browser bar | `android/assetlinks.template.json`, see step 4 |
| Privacy policy URL | `https://fleiggy01-ctrl.github.io/Neon-Tower-Attack/privacy.html` |
| Store icon, feature graphic, 2 to 8 phone screenshots | In `store/`, see `store/LISTING.md` |
| Data safety, content rating, target audience, ads declaration | Answers in `store/LISTING.md` |
| Closed test with at least 12 testers for 14 days in a row (personal developer accounts created after 13 November 2023) | You need to recruit testers before production access is granted |
| Developer account | One-time USD 25 fee and identity verification |
| Package name | `io.github.fleiggy01ctrl.neontowerattack` (permanent once uploaded) |

The game already covers the app quality basics: full screen, safe-area insets, touch targets of 44 px or more, portrait and landscape, the Android back button pauses a battle, it works offline, and it has no ads, accounts or tracking.

## 1. Build the app bundle

### Option A: PWABuilder (works from a phone browser)
1. Open https://www.pwabuilder.com and enter `https://fleiggy01-ctrl.github.io/Neon-Tower-Attack/`.
2. Choose **Package for stores > Android > Generate package**.
3. In the options set:
   - Package ID: `io.github.fleiggy01ctrl.neontowerattack`
   - App name: `Neon Tower Attack`, launcher name: `Neon Attack`
   - Version `1.0.0`, version code `1`
   - Display mode: Fullscreen
   - Signing key: **Create new**. Fill in your name and choose passwords you will keep.
4. Download the zip. It holds the `.aab` to upload, an `.apk` for testing on your own phone, the signing key (`signing.keystore`) with `signing-key-info.txt`, and `assetlinks.json`.
5. **Store the signing key and its passwords somewhere safe and private** (a password manager or private cloud drive). Never put them in this repository. Every future update must be signed with the same upload key. If you lose it, Google support can reset it, but that takes days.

### Option B: Bubblewrap (command line)
`android/twa-manifest.json` holds the settings for this game. On a computer with Node.js:
```
npm i -g @bubblewrap/cli
mkdir build && cp android/twa-manifest.json build/ && cd build
keytool -genkeypair -keystore upload-key.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000
bubblewrap update --skipVersionUpgrade
bubblewrap build
```
Bubblewrap downloads JDK 17 and the Android build tools on first run. The output is `app-release-bundle.aab` and `app-release-signed.apk`. This exact configuration was test-built successfully; the APK reported package `io.github.fleiggy01ctrl.neontowerattack`, target SDK 36, and no permissions.

## 2. Create the app in Play Console
1. https://play.google.com/console > **Create app**. Name `Neon Tower Attack`, Game, Free, accept the declarations.
2. Fill in the store listing and **Policy > App content** from `store/LISTING.md`.
3. Leave **Play App Signing** on (default).

## 3. Upload to a closed test
1. **Test and release > Testing > Closed testing > Create track**, add a tester email list with at least 12 people.
2. Create a release, upload the `.aab`, roll it out.
3. Testers must stay opted in for 14 days in a row before you can apply for production access (Dashboard > Apply for production).

## 4. Digital Asset Links (removes the browser bar)
Android checks `https://fleiggy01-ctrl.github.io/.well-known/assetlinks.json`. This file has to sit at the root of the domain, which on GitHub Pages means a separate repository named `fleiggy01-ctrl.github.io`. The game's own repository cannot serve it.

1. In Play Console open **Test and release > Setup > App signing** and copy the **SHA-256 certificate fingerprint** of the *App signing key*. Also copy the *Upload key* fingerprint so the APK you sideload works too.
2. Copy `android/assetlinks.template.json`, replace the placeholder with those fingerprints (keep both entries), and publish it as `.well-known/assetlinks.json` in the `fleiggy01-ctrl.github.io` repository. Add an empty file named `.nojekyll` at the root of that repository so GitHub Pages serves the `.well-known` folder.
3. Check it at https://developers.google.com/digital-asset-links/tools/generator, or open the installed app: if no address bar shows, it worked.

Play Console can also show a ready-made file under **Grow users > Deep links**.

## 5. Updates
- Web changes (game code, levels, art) go live through GitHub Pages; players get them without a new Play release. Bump `CACHE` in `sw.js` each time.
- A new Play release is needed only for Android-side changes (name, icon, package settings, target API). Raise `appVersionCode` by 1 and `appVersionName` in `android/twa-manifest.json` (or the PWABuilder options) every time, and sign with the same upload key.
- Each August, check Google's new target API level and rebuild with the latest Bubblewrap or PWABuilder.

## Alternative: Capacitor
If you later want native features (for example Play Games achievements), wrap the folder with Capacitor instead: `npm i @capacitor/core @capacitor/cli @capacitor/android`, `npx cap init`, set `webDir` to this folder, `npx cap add android`, then build the bundle in Android Studio. The game then ships inside the app and no Digital Asset Links file is needed.
