# Publishing to Google Play

The game is a static web app (no build step) packaged as an installable PWA, so it can ship as a Trusted Web Activity (TWA). Nothing in the app depends on a server, and it plays offline through `sw.js`.

## What is already in place
- `manifest.webmanifest`: name, `display: fullscreen`, `orientation: any` (the in-game View setting switches portrait/landscape), theme colours, 192/512 icons and a maskable icon.
- `sw.js`: offline cache. Bump `CACHE` when you ship new assets.
- `icons/`: app icons. `store/`: 1024x500 feature graphic and three phone screenshots (390x844).
- Safe-area insets, no zoom, touch targets of 44px or more, Android back button pauses a level.
- No accounts, ads, analytics or network calls. Save data stays in local storage.

## Package with Bubblewrap (recommended)
1. Host the folder over HTTPS (GitHub Pages, Netlify, etc.).
2. `npm i -g @bubblewrap/cli`, then `bubblewrap init --manifest https://YOUR_HOST/manifest.webmanifest`.
3. Choose package id (for example `com.yourname.neontowerattack`), keep fullscreen display, and let it generate the signing key. Keep the key and its passwords safe.
4. `bubblewrap build` produces `app-release-bundle.aab` (upload this to Play) and an APK for testing.
5. Digital Asset Links: publish the `assetlinks.json` that Bubblewrap prints at `https://YOUR_HOST/.well-known/assetlinks.json`, using the SHA-256 fingerprint of the Play App Signing key (shown in Play Console under App integrity). Without it the app shows a browser address bar.

## Alternative: Capacitor
`npm i @capacitor/core @capacitor/cli @capacitor/android`, `npx cap init`, set `webDir` to this folder, `npx cap add android`, `npx cap sync`, then build the bundle in Android Studio. Use this if you later want native features.

## Play Console checklist
- Target the API level Google currently requires for new apps (Bubblewrap and Capacitor templates track this; check before upload).
- App bundle (`.aab`), not APK.
- Store listing: 512x512 icon (`icons/icon-512.png`), feature graphic (`store/feature-graphic-1024x500.png`), at least two phone screenshots (`store/`). Add landscape or tablet shots if you want tablet listing.
- Privacy policy URL is required even for apps that collect nothing. `privacy.html` is that policy: host the game and use `https://YOUR_HOST/privacy.html`.
- Data safety form: no data collected or shared.
- Content rating questionnaire: cartoon violence between abstract shapes, no ads, no purchases.
- Music is generated in code from original patterns, so there are no third-party audio licences to declare.
