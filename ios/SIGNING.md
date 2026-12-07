# Signing and App Store guide

The IPA in `ios/dist/` (and on the `ios-v1.0` release) is **unsigned**. iOS will
not install it until it is signed with an Apple certificate. There are four
realistic routes.

---

## 1. Free Apple ID (sideload, 7 days)

Best for trying it on your own phone.

1. Install **Sideloadly** (Windows/macOS) or **AltStore** (macOS/Windows).
2. Connect the iPhone and drag the IPA you want from the latest GitHub Release
   (`Atlas-leaflet.ipa`, `Atlas-openlayers.ipa` or `Atlas-maplibre.ipa`) into the tool.
3. Sign in with your Apple ID; the tool creates a free certificate and installs
   the app.
4. On the phone: Settings → General → VPN & Device Management → trust the
   developer profile.

Limits: certificate expires after **7 days** (re-sign to renew), max 3 apps,
and the app must be refreshed weekly. No App Store, no TestFlight.

## 2. Paid Apple Developer Program ($99/year)

Needed for TestFlight, Ad Hoc distribution and the App Store.

1. Enrol at <https://developer.apple.com/programs/> (individual or organisation;
   organisations need a D-U-N-S number). Approval is usually 1–2 days.
2. On a Mac, generate the project and open it:
   ```bash
   cd ios
   cp -R ../site Web
   brew install xcodegen && xcodegen generate
   open Atlas.xcodeproj
   ```
3. Select the **Atlas** target → Signing & Capabilities → check *Automatically
   manage signing* → choose your team. If the bundle id is taken, change
   `com.orlandito.tampacrocodilianatlas` to something unique.
4. Plug in the iPhone and press Run to confirm it works on device.

### TestFlight

Product → Archive → Distribute App → **App Store Connect** → Upload. In App
Store Connect, add the build to TestFlight. Internal testers (up to 100, same
team) need no review; external testers need a short beta review.

### App Store

1. App Store Connect → My Apps → **+** → New App. Use the same bundle id.
2. Fill in name, subtitle, category, description, keywords, support URL and
   **privacy policy URL**.
3. Upload screenshots for 6.7", 6.5" and 5.5" iPhones (and 12.9" iPad if you
   keep iPad support), plus an app icon (already in the project).
4. Age rating: 4+. Export compliance: the app uses only standard HTTPS, so
   `ITSAppUsesNonExemptEncryption=false` is already set in `Info.plist`.
5. Submit for review. First reviews typically take 1–3 days.

**The main risk is guideline 4.2 – Minimum Functionality.** Apps that are just a
repackaged website can be rejected. This app bundles its content offline and is
a data visualisation tool rather than a browser, which helps, but if review
pushes back, add native value: offline map tiles, local notifications for
sightings, a widget, location-aware "danger nearby" alerts, or native sharing.

Other guidelines to keep in mind: 5.1 (privacy — the app collects nothing, but
the privacy policy must say so), 2.1 (complete metadata, demo account not
needed), and 1.2 (user-generated content — not applicable, the app is read-only).

## 3. Ad Hoc (100 devices, no review)

With the paid programme: register device UDIDs, create an Ad Hoc provisioning
profile, export with `xcodebuild -exportArchive` using
`method: ad-hoc`. Good for a small group of testers without TestFlight review.

## 4. CI signing (automated releases)

The current workflow builds unsigned. To sign in GitHub Actions you need to add
these repository secrets:

| Secret | What it is |
|---|---|
| `BUILD_CERTIFICATE_BASE64` | your `.p12` distribution certificate, base64 |
| `P12_PASSWORD` | password for the `.p12` |
| `PROVISIONING_PROFILE_BASE64` | the `.mobileprovision`, base64 |
| `KEYCHAIN_PASSWORD` | any temporary password |
| `TEAM_ID` | 10-character Apple team id |
| `ASC_KEY_ID` / `ASC_ISSUER_ID` / `ASC_PRIVATE_KEY` | App Store Connect API key for upload |

Then `xcodebuild archive` + `-exportArchive` with an `ExportOptions.plist`
(`method: app-store-connect`), followed by `xcrun altool --upload-app` or
`fastlane pilot upload`. Signing secrets never belong in the repo — they go in
GitHub → Settings → Secrets and variables → Actions.

---

## What you cannot skip

- Apple requires a **paid account** for the App Store and TestFlight.
- Certificates and provisioning profiles are tied to **your** Apple ID; nobody
  can sign the IPA for you without those credentials.
- An unsigned IPA is only useful as input to a re-signing tool.
